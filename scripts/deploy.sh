#!/bin/bash
set -e

ORIGINAL_ARGS=("$@")
RECEIVED_SECRET="${1:-}"
# Optional target image SHA (arg 2). When set, deploy that exact :<sha> image
# tag instead of :latest, enabling SHA-pinned deploys + rollback to a prior SHA.
DEPLOY_SHA="${2:-}"
EXPECTED_SECRET="${DEPLOY_WEBHOOK_SECRET:-}"
DEPLOY_DIR="${DEPLOY_DIR:-/repo}"
DISCORD_WEBHOOK="${DISCORD_DEPLOY_WEBHOOK:-}"
LOG_PREFIX="[deploy]"
LOCK_DIR="/tmp/lucky-deploy.lock"
LOCK_PID_FILE="$LOCK_DIR/pid"
COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-lucky}"
# A re-exec'd copy runs from a temp file, so it gets the real scripts dir passed in.
SCRIPT_DIR="${LUCKY_DEPLOY_SCRIPT_DIR:-$(CDPATH= cd -- "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
# Checksum of this script as launched. cksum is POSIX and ships in busybox
# (the webhook image is alpine), unlike a guaranteed sha256sum.
SELF_HASH="$(cksum <"${BASH_SOURCE[0]}" 2>/dev/null || true)"
# The re-exec'd temp copy is already open in bash; unlink it so nothing leaks.
[[ -n "${LUCKY_DEPLOY_TMP_SCRIPT:-}" ]] && rm -f "$LUCKY_DEPLOY_TMP_SCRIPT"

export COMPOSE_PROJECT_NAME
GITHUB_DEPLOY_STATUS_TOKEN="${GITHUB_DEPLOY_STATUS_TOKEN:-}"
GITHUB_REPO="${GITHUB_REPO:-LucasSantana-Dev/Lucky}"
DEPLOY_FINAL_STATE="failure"
DEPLOY_FINAL_DESC="Deploy failed"
DEPLOYED_SHA=""
# Records the last SHA that deployed AND passed all health checks. Used as the
# auto-rollback target when a subsequent deploy fails its health checks.
LAST_GOOD_FILE="${LAST_GOOD_FILE:-${DEPLOY_DIR}/.deploy-last-good-sha}"

log() { echo "$LOG_PREFIX $(date '+%H:%M:%S') $1"; }

# Per-phase timing (observability only). phase_start/phase_end log
# "phase=<name> seconds=<n>"; names must be shell identifiers. Phases may nest.
# A phase left open by an early return/exit is reported by phase_flush as
# "phase=<name> seconds=<n> unfinished" (called on failure paths and in _on_exit).
# DEPLOY_T0 survives the re-exec so phase=total covers the whole run.
DEPLOY_T0="${LUCKY_DEPLOY_T0:-$(date +%s)}"
export LUCKY_DEPLOY_T0="$DEPLOY_T0"
_PHASES_OPEN=""
phase_start() {
    printf -v "_PHASE_T0_$1" '%s' "$(date +%s)"
    case " $_PHASES_OPEN " in *" $1 "*) ;; *) _PHASES_OPEN="${_PHASES_OPEN:+$_PHASES_OPEN }$1" ;; esac
}
phase_end() {
    local _t0="_PHASE_T0_$1" _p _rest=""
    log "phase=$1 seconds=$(( $(date +%s) - ${!_t0} ))"
    for _p in $_PHASES_OPEN; do
        [[ "$_p" == "$1" ]] || _rest="${_rest:+$_rest }$_p"
    done
    _PHASES_OPEN="$_rest"
}
phase_flush() {
    local _p _t0
    for _p in $_PHASES_OPEN; do
        _t0="_PHASE_T0_$_p"
        log "phase=$_p seconds=$(( $(date +%s) - ${!_t0} )) unfinished"
    done
    _PHASES_OPEN=""
}

resolve_cloudflared_config_dir() {
    if [[ -n "${CLOUDFLARED_CONFIG_DIR:-}" ]]; then
        echo "$CLOUDFLARED_CONFIG_DIR"
        return
    fi

    if [[ -f "$DEPLOY_DIR/cloudflared/config-lucky.yml" ]]; then
        echo "$DEPLOY_DIR/cloudflared"
        return
    fi

    if [[ -d "/home/luk-server/.cloudflared" ]]; then
        echo "/home/luk-server/.cloudflared"
        return
    fi

    echo "${HOME}/.cloudflared"
}

resolve_compose_workdir() {
    if [[ -n "${COMPOSE_WORKDIR:-}" ]]; then
        echo "$COMPOSE_WORKDIR"
        return
    fi

    local existing_workdir
    existing_workdir=$(docker inspect lucky-backend \
        --format '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' \
        2>/dev/null || true)

    if [[ -n "$existing_workdir" ]]; then
        echo "$existing_workdir"
        return
    fi

    echo "$DEPLOY_DIR"
}

docker_compose() {
    docker compose \
        --project-directory "$COMPOSE_WORKDIR" \
        -p "$COMPOSE_PROJECT_NAME" \
        "$@"
}

resolve_http_probe_script() {
    local script_path="$SCRIPT_DIR/http-probe.sh"

    if [[ -x "$script_path" ]]; then
        echo "$script_path"
        return
    fi

    echo "$DEPLOY_DIR/scripts/http-probe.sh"
}

# POST a JSON body to a URL. Uses busybox wget, NOT curl: this script runs
# inside the webhook container (minimal Alpine), which ships wget but not curl —
# curl calls here failed with "command not found", so a failed deploy could not
# report its homelab-deploy commit status and surfaced as a SHA-mismatch timeout
# instead of its real cause (#1837). Best-effort: never fail the deploy on a
# reporting error. $3 is an optional GitHub token for the status API.
post_json() {
    local url="$1" body="$2" token="${3:-}"
    if [[ -n "$token" ]]; then
        wget -q -O /dev/null \
            --header "Authorization: token $token" \
            --header "Content-Type: application/json" \
            --post-data "$body" "$url" || true
    else
        wget -q -O /dev/null \
            --header "Content-Type: application/json" \
            --post-data "$body" "$url" || true
    fi
}

notify() {
    local color="$1" title="$2" desc="$3"
    [[ -z "$DISCORD_WEBHOOK" ]] && return
    local commit_msg commit_sha
    commit_sha=$(git -C "$DEPLOY_DIR" rev-parse --short HEAD 2>/dev/null || echo "unknown")
    commit_msg=$(git -C "$DEPLOY_DIR" log -1 --format='%s' 2>/dev/null || echo "unknown")
    post_json "$DISCORD_WEBHOOK" "{
            \"embeds\": [{
                \"title\": \"$title\",
                \"description\": \"$desc\",
                \"color\": $color,
                \"fields\": [
                    {
                        \"name\": \"Commit\",
                        \"value\": \"'$commit_sha' $commit_msg\",
                        \"inline\": false
                    }
                ],
                \"timestamp\": \"$(date -u +%Y-%m-%dT%H:%M:%SZ)\"
            }]
        }"
}

print_targeted_logs() {
    log "Collecting backend/frontend/bot/nginx/render/postgres/redis logs..."
    docker_compose logs --tail=80 --no-color backend frontend bot nginx render postgres redis || true
}

verify_cloudflared_config() {
    local config_dir="$1"
    local config_path="$config_dir/config-lucky.yml"
    local credentials_container_path
    local credentials_basename
    local credentials_host_path

    if [[ ! -f "$config_path" ]]; then
        log "ERROR: cloudflared config not found at $config_path"
        return 1
    fi

    credentials_container_path=$(awk -F': ' \
        '/^credentials-file:/ {print $2}' "$config_path" | tr -d '\r' | tail -1)

    if [[ -z "$credentials_container_path" ]]; then
        log "ERROR: credentials-file missing in $config_path"
        return 1
    fi

    credentials_basename=$(basename "$credentials_container_path")
    credentials_host_path="$config_dir/$credentials_basename"

    if [[ ! -f "$credentials_host_path" ]]; then
        log "ERROR: cloudflared credentials not found at $credentials_host_path"
        log "ERROR: expected by config credentials-file=$credentials_container_path"
        return 1
    fi

    log "Cloudflare tunnel config verified at $config_path"
}

require_running_containers() {
    local missing=()
    local not_running=()
    local container running expected_service

    # Derive expected services from docker-compose config, excluding one-shots.
    # cloudflared runs with a profile and is not required for core deploy success.
    # webhook is a deployment helper (not a user-facing service) and runs on demand.
    # alertmanager-config is a one-shot renderer for the observability profile
    # (docker-compose.yml): it is expected to exit 0 and stay stopped, so it
    # must never be treated as a required long-running container.
    # bgutil-pot (PO token sidecar) is best-effort: the bot runs without it, so
    # a missing or stopped sidecar must never fail a deploy or trigger rollback.
    local excluded_pattern="^(cloudflared|webhook|alertmanager-config|bgutil-pot)$"
    # render has no image for SHAs older than its introduction; a rollback that
    # could not pull it (ROLLBACK_SKIP_RENDER=1) must not be failed on it.
    if [[ "${ROLLBACK_SKIP_RENDER:-0}" == "1" ]]; then
        excluded_pattern="^(cloudflared|webhook|alertmanager-config|bgutil-pot|render)$"
    fi
    local expected_services
    expected_services=$(docker_compose config --services 2>/dev/null | grep -v -E "$excluded_pattern" || true)

    if [[ -z "$expected_services" ]]; then
        log "ERROR: could not derive expected services from docker-compose config"
        return 1
    fi

    # Prefix service names with project name to get container names.
    # docker-compose creates containers named <project>-<service>.
    while IFS= read -r expected_service; do
        container="${COMPOSE_PROJECT_NAME}-${expected_service}"

        if ! docker inspect "$container" >/dev/null 2>&1; then
            missing+=("$container")
            continue
        fi

        running=$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || echo "false")
        if [[ "$running" != "true" ]]; then
            not_running+=("$container")
        fi
    done <<< "$expected_services"

    if [[ "${#missing[@]}" -gt 0 ]] || [[ "${#not_running[@]}" -gt 0 ]]; then
        [[ "${#missing[@]}" -gt 0 ]] && log "ERROR: missing containers: ${missing[*]}"
        [[ "${#not_running[@]}" -gt 0 ]] && \
            log "ERROR: containers not running: ${not_running[*]}"
        return 1
    fi

    return 0
}

resolve_postgres_password() {
    if [[ -n "${POSTGRES_PASSWORD:-}" ]]; then
        echo "$POSTGRES_PASSWORD"
        return
    fi

    local env_file="$COMPOSE_WORKDIR/.env"
    if [[ -f "$env_file" ]]; then
        local value
        value=$(awk -F= '/^POSTGRES_PASSWORD=/{print substr($0, index($0, "=") + 1); exit}' \
            "$env_file")
        if [[ -n "$value" ]]; then
            echo "$value"
            return
        fi
    fi

    echo ""
}

archive_local_checkout_state() {
    local changes archive_root timestamp archive_prefix stash_label stash_output
    changes="$(git status --porcelain 2>/dev/null || true)"
    if [[ -z "$changes" ]]; then
        log "Checkout is clean before origin sync"
        return 0
    fi

    archive_root="${DEPLOY_ARCHIVE_DIR:-${HOME}/.lucky/deploy-archive}"
    timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
    archive_prefix="${archive_root}/${timestamp}"

    if ! mkdir -p "$archive_root"; then
        log "ERROR: CHECKOUT_RECOVERY_FAILED (cannot create archive dir: $archive_root)"
        return 1
    fi

    git status --short >"${archive_prefix}-status.txt"
    git diff >"${archive_prefix}-tracked.diff"
    git diff --cached >"${archive_prefix}-staged.diff"
    git ls-files --others --exclude-standard >"${archive_prefix}-untracked.txt"

    stash_label="deploy-archive-${timestamp}"
    stash_output="$(git stash push -u -m "$stash_label" 2>&1 || true)"

    if [[ "$stash_output" == *"No local changes to save"* ]]; then
        log "Checkout drift archive skipped (changes disappeared during snapshot)"
        return 0
    fi

    if ! git stash list | grep -qF "$stash_label"; then
        log "ERROR: CHECKOUT_RECOVERY_FAILED (stash failed: $stash_output)"
        return 1
    fi

    log "Archived checkout drift at ${archive_prefix}-* with stash ${stash_label}"
    return 0
}

sync_checkout_to_origin_main() {
    local drift_after_reset

    if ! archive_local_checkout_state; then
        return 1
    fi

    if ! git fetch origin main; then
        log "ERROR: CHECKOUT_FETCH_FAILED (git fetch origin main)"
        return 1
    fi

    if ! git reset --hard origin/main; then
        log "ERROR: CHECKOUT_RECOVERY_FAILED (git reset --hard origin/main)"
        return 1
    fi

    if ! git clean -fd; then
        log "ERROR: CHECKOUT_RECOVERY_FAILED (git clean -fd)"
        return 1
    fi

    drift_after_reset="$(git status --porcelain 2>/dev/null || true)"
    if [[ -n "$drift_after_reset" ]]; then
        log "ERROR: CHECKOUT_RECOVERY_FAILED (tree not clean after reset)"
        return 1
    fi

    log "Checkout synced to origin/main and verified clean"
    return 0
}

wait_for_postgres_ready() {
    local label="$1"
    local attempt max_attempts
    max_attempts=30

    for attempt in $(seq 1 "$max_attempts"); do
        # pg_isready exits 0 only when postgres is accepting connections.
        # Run inside the postgres container since the database host is only
        # resolvable from within the compose network.
        # The role comes from the container env: prod has no "postgres" role,
        # and probing as one logs FATAL on every deploy (#3068).
        if docker_compose exec -T postgres sh -c \
            'pg_isready -U "$POSTGRES_USER"' >/dev/null 2>&1; then
            log "$label ready"
            return 0
        fi

        log "$label not ready - attempt $attempt/$max_attempts"
        sleep 2
    done

    log "ERROR: timed out waiting for $label readiness (pg_isready failed after $max_attempts attempts)"
    return 1
}

wait_for_http_ready() {
    local label="$1"
    local url="$2"
    local body_pattern="$3"
    local attempt response http_code body probe_script
    probe_script="$(resolve_http_probe_script)"

    for attempt in $(seq 1 18); do
        response=$("$probe_script" "$url" || true)
        http_code=$(printf '%s\n' "$response" | sed -n '1p')
        body=$(printf '%s\n' "$response" | sed '1d')

        if [[ "$http_code" = "200" ]] && echo "$body" | grep -Eq "$body_pattern"; then
            log "$label ready (HTTP 200)"
            return 0
        fi

        if [[ "$http_code" =~ ^5[0-9][0-9]$ ]]; then
            log "$label upstream unavailable (HTTP $http_code) - attempt $attempt/18"
        else
            log "$label not ready (HTTP $http_code) - attempt $attempt/18"
        fi

        sleep 5
    done

    log "ERROR: timed out waiting for $label readiness at $url"
    return 1
}

acquire_lock() {
    if mkdir "$LOCK_DIR" 2>/dev/null; then
        echo "$$" >"$LOCK_PID_FILE"
        return 0
    fi

    # Re-exec keeps the PID, so a lock held by our own PID after the handoff
    # is ours, never contention.
    if [[ "${LUCKY_DEPLOY_REEXEC:-}" == "1" && "$(cat "$LOCK_PID_FILE" 2>/dev/null || true)" == "$$" ]]; then
        return 0
    fi

    local existing_pid=""
    if [[ -f "$LOCK_PID_FILE" ]]; then
        existing_pid=$(cat "$LOCK_PID_FILE" 2>/dev/null || true)
    fi

    if [[ -n "$existing_pid" ]] && kill -0 "$existing_pid" 2>/dev/null; then
        return 1
    fi

    rm -rf "$LOCK_DIR" 2>/dev/null || true
    mkdir "$LOCK_DIR" 2>/dev/null || return 1
    echo "$$" >"$LOCK_PID_FILE"
    return 0
}

# The checkout sync replaces deploy.sh on disk (unlink + create), but bash keeps
# executing the old copy from its open fd while compose files and service lists
# come from the new checkout. If the synced script differs, re-exec it once.
reexec_if_script_changed() {
    local synced="$DEPLOY_DIR/scripts/deploy.sh" synced_hash tmp_script
    [[ "${LUCKY_DEPLOY_REEXEC:-}" == "1" ]] && return 0
    [[ -z "$SELF_HASH" ]] && return 0
    if [[ ! -r "$synced" ]]; then
        log "WARN: synced $synced missing or unreadable; continuing with the running script"
        return 0
    fi
    synced_hash="$(cksum <"$synced" 2>/dev/null || true)"
    [[ -z "$synced_hash" || "$synced_hash" == "$SELF_HASH" ]] && return 0

    # Run a private copy so a later checkout change cannot swap the file under bash.
    tmp_script="$(mktemp 2>/dev/null || true)"
    if [[ -z "$tmp_script" ]] || ! cp "$synced" "$tmp_script" 2>/dev/null \
        || [[ "$(cksum <"$tmp_script" 2>/dev/null || true)" != "$synced_hash" ]]; then
        [[ -n "$tmp_script" ]] && rm -f "$tmp_script"
        log "WARN: could not stage a verified copy of $synced; continuing with the running script"
        return 0
    fi

    log "Synced deploy.sh differs from the running copy; re-executing the synced script"
    # exec keeps this PID, so the lock stays held across the handoff and the new
    # process recognises it in acquire_lock. Clearing the EXIT trap stops the old
    # image from posting a failure status; the new one posts its own.
    trap - EXIT
    export LUCKY_DEPLOY_REEXEC=1 LUCKY_DEPLOY_SCRIPT_DIR="${synced%/*}" LUCKY_DEPLOY_TMP_SCRIPT="$tmp_script"
    exec bash "$tmp_script" "${ORIGINAL_ARGS[@]}"
}

post_deploy_status() {
    [[ -z "$GITHUB_DEPLOY_STATUS_TOKEN" ]] && return 0
    [[ -z "$DEPLOYED_SHA" ]] && return 0
    post_json \
        "https://api.github.com/repos/${GITHUB_REPO}/statuses/${DEPLOYED_SHA}" \
        "{\"state\":\"${1}\",\"description\":\"${2}\",\"context\":\"homelab-deploy\"}" \
        "$GITHUB_DEPLOY_STATUS_TOKEN"
}

# Runs all post-rollout health checks. Returns 0 if healthy, 1 on the first hard
# failure (no `exit`, so the caller can decide to roll back). A slow/absent bot
# gateway after the timeout is a non-fatal WARN, matching prior behavior.
run_health_checks() {
    # A bot recreated by compose is named lucky-bot-N (the service has no
    # container_name, so a deploy standby can run next to it); every check
    # below looks for lucky-bot.
    if declare -F bot_settle_name >/dev/null; then
        bot_settle_name
    fi
    # Test affordance (NOT for normal use): a one-shot sentinel forces a single
    # health-check failure so the auto-rollback path can be validated against a
    # real deploy. Lives in /tmp so the deploy's `git clean` can't remove it, and
    # self-deletes after one use. Absent in all normal operation.
    if [[ -f /tmp/lucky-simulate-health-fail ]]; then
        # Best-effort delete; never let an undeletable sentinel abort the deploy.
        rm -f /tmp/lucky-simulate-health-fail 2>/dev/null || true
        log "TEST: simulated health-check failure (one-shot sentinel consumed)"
        return 1
    fi

    log "Waiting for health checks..."
    phase_start health_sleep
    sleep 10
    phase_end health_sleep

    log "Service status:"
    docker_compose ps --format "table {{.Name}}\t{{.Status}}"

    if ! require_running_containers; then
        print_targeted_logs
        log "HEALTH: required services are not running"
        return 1
    fi

    # render ships a container healthcheck; running is not enough. Skipped on
    # the optional (render image unavailable) rollback/pinned paths.
    if [[ "${ROLLBACK_SKIP_RENDER:-0}" != "1" ]]; then
        local render_container="${COMPOSE_PROJECT_NAME}-render" render_health="" waited=0
        phase_start health_render
        while (( waited < 60 )); do
            render_health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$render_container" 2>/dev/null || true)
            [[ "$render_health" == "healthy" ]] && break
            sleep 5
            waited=$((waited + 5))
        done
        phase_end health_render
        if [[ "$render_health" != "healthy" ]]; then
            print_targeted_logs
            log "HEALTH: render did not become healthy (status='${render_health:-none}')"
            return 1
        fi
    fi

    phase_start health_http
    if ! wait_for_http_ready \
        "API health" \
        "http://nginx:8080/api/health" \
        '"status"[[:space:]]*:[[:space:]]*"ok"'; then
        print_targeted_logs
        log "HEALTH: API health endpoint did not become ready"
        return 1
    fi

    if ! wait_for_http_ready \
        "Auth config health" \
        "http://nginx:8080/api/health/auth-config" \
        '"auth"[[:space:]]*:'; then
        print_targeted_logs
        log "HEALTH: Auth config endpoint did not become ready"
        return 1
    fi

    # Frontend dashboard: the SPA is served by the long-running lucky-frontend
    # container (nginx) and reverse-proxied at "/". Previously the deploy started
    # lucky-frontend but never verified it, so a down/broken frontend (the surface
    # hosting the dashboard features) passed as a successful deploy. Verify the
    # SPA actually renders by matching the React mount point in the served HTML.
    if ! wait_for_http_ready \
        "Frontend dashboard" \
        "http://nginx:8080/" \
        'id="root"'; then
        print_targeted_logs
        log "HEALTH: frontend dashboard did not serve the SPA (lucky-frontend down or stale image?)"
        return 1
    fi
    phase_end health_http

    log "Waiting for bot gateway health (start-period: 45s, timeout: 90s)..."
    local bot_deadline bot_health
    phase_start health_bot
    bot_deadline=$(( SECONDS + 90 ))
    while [[ $SECONDS -lt $bot_deadline ]]; do
        bot_health=$(docker inspect lucky-bot --format '{{.State.Health.Status}}' 2>/dev/null || echo "none")
        if [[ "$bot_health" == "healthy" ]]; then
            log "Bot gateway healthy"
            break
        fi
        if [[ "$bot_health" == "unhealthy" ]]; then
            log "HEALTH: bot container unhealthy (Discord gateway not connected)"
            # `--no-color` is a `docker compose logs` flag; `docker logs`
            # rejects it with "unknown flag", and 2>/dev/null || true swallowed
            # that. This line is the ONLY explanation of a failed bot deploy and
            # it printed nothing on every auto-rollback since it was written --
            # the v2.40.0 logs had to be recovered from Loki instead. Keep
            # stderr: a broken diagnostic must be loud.
            docker logs lucky-bot --tail=60 2>&1 || true
            return 1
        fi
        sleep 5
    done
    bot_health=$(docker inspect lucky-bot --format '{{.State.Health.Status}}' 2>/dev/null || echo "none")
    if [[ "$bot_health" != "healthy" ]]; then
        log "WARN: bot health status '${bot_health}' after 90s (Discord may be slow — proceeding)"
    fi
    phase_end health_bot

    return 0
}

# Succeeds (render is OPTIONAL) only when the target commit is present in the
# checkout and has no packages/render/Cargo.toml, i.e. it predates the render
# service. deploy.sh syncs DEPLOY_DIR to origin/main first, so every released
# SHA is an ancestor and resolvable. An unknown commit or any git error fails
# closed: render stays mandatory.
render_optional_for_sha() {
    local sha="$1"
    [[ -n "$sha" ]] || return 1
    git -C "$DEPLOY_DIR" cat-file -e "${sha}^{commit}" 2>/dev/null || return 1
    ! git -C "$DEPLOY_DIR" cat-file -e "${sha}:packages/render/Cargo.toml" 2>/dev/null
}

# Recreating the bot drops every active voice session (#2747). Image IDs cannot
# tell whether the bot changed: docker-publish rebuilds all services on every
# release and bakes COMMIT_SHA plus the root package.json version into the bot
# image, so its ID changes even when no bot code did. Instead compare sources:
# the running bot's baked COMMIT_SHA against DEPLOYED_SHA, over everything the
# production-bot stage is built from. Release-please "version" bumps in the
# manifests are ignored, so a skipped bot keeps reporting the older version and
# Sentry release, which is the code it actually runs. Specs and snapshots are
# excluded too: the bot and shared tsconfigs leave them out of dist.
BOT_SOURCE_PATHS=(
    packages/bot packages/shared prisma Dockerfile .dockerignore
    ':(exclude)packages/bot/package.json' ':(exclude)packages/shared/package.json'
    ':(exclude,glob)**/*.spec.ts' ':(exclude,glob)**/*.test.ts' ':(exclude,glob)**/__snapshots__/**'
)
BOT_MANIFEST_PATHS=(package.json package-lock.json packages/bot/package.json packages/shared/package.json)

# The production-bot build also pulls unpinned inputs (yt-dlp, apk upgrades,
# npm@latest) that no git diff sees, so a bot older than this is recreated anyway.
BOT_MAX_AGE_SECONDS=$((7 * 24 * 3600))

# Succeeds only when the running bot can be left alone: it is running and
# healthy, its image is younger than BOT_MAX_AGE_SECONDS, its compose config (env, env_file,
# volumes, labels, restart policy...) matches the current one apart from the
# image tag, and no bot input changed between its commit and DEPLOYED_SHA.
# Any unknown or error fails closed: recreate.
bot_recreate_skippable() {
    local state running health image_id image label created created_s sha hash manifest_diff
    state=$(docker inspect lucky-bot --format \
        '{{.State.Running}} {{.State.Health.Status}} {{.Image}} {{.Config.Image}} {{index .Config.Labels "com.docker.compose.config-hash"}}' \
        2>/dev/null) || return 1
    read -r running health image_id image label <<<"$state"
    # docker inspect also succeeds for an exited container; a stopped bot must
    # go through the normal `up` path or the rollout would leave it stopped. An
    # unhealthy one is recreated too, as every deploy did before.
    [[ "$running" == "true" && "$health" == "healthy" ]] || return 1
    [[ -n "$label" && -n "$DEPLOYED_SHA" ]] || return 1
    # Age is the image build time, not the container's: a container recreated
    # from an older image (e.g. an auto-rollback target) would reset the clock.
    # Inspect by ID, since the pull may have moved a :latest tag. .Created is
    # RFC 3339 (2026-10-18T21:39:32.123Z); busybox date parses the
    # "YYYY-MM-DD hh:mm:ss" prefix.
    created=$(docker image inspect "$image_id" --format '{{.Created}}' 2>/dev/null) || return 1
    created_s=$(date -u -d "${created:0:10} ${created:11:8}" +%s 2>/dev/null) || return 1
    if (( $(date -u +%s) - created_s > BOT_MAX_AGE_SECONDS )); then
        log "Bot recreate needed: image older than $((BOT_MAX_AGE_SECONDS / 86400)) days"
        return 1
    fi

    sha=$(docker inspect lucky-bot --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
        | sed -n 's/^COMMIT_SHA=//p' | head -1)
    [[ "$sha" =~ ^[0-9a-fA-F]{7,40}$ ]] || return 1
    git -C "$DEPLOY_DIR" cat-file -e "${sha}^{commit}" 2>/dev/null || return 1
    git -C "$DEPLOY_DIR" cat-file -e "${DEPLOYED_SHA}^{commit}" 2>/dev/null || return 1

    # The config-hash label was computed with the running image tag; hash the
    # current compose config under that same tag so only real config changes
    # differ (a pinned deploy changes IMAGE_TAG every time).
    hash=$(export IMAGE_TAG="${image##*:}"; docker_compose config --hash bot 2>/dev/null \
        | awk '$1 == "bot" { print $2 }')
    if [[ -z "$hash" || "$hash" != "$label" ]]; then
        log "Bot recreate needed: compose config changed"
        return 1
    fi

    if ! git -C "$DEPLOY_DIR" diff --quiet "$sha" "$DEPLOYED_SHA" -- "${BOT_SOURCE_PATHS[@]}"; then
        log "Bot recreate needed: bot sources changed since ${sha:0:7}"
        return 1
    fi
    manifest_diff=$(git -C "$DEPLOY_DIR" diff -U0 "$sha" "$DEPLOYED_SHA" -- "${BOT_MANIFEST_PATHS[@]}") || return 1
    if printf '%s\n' "$manifest_diff" \
        | grep -E '^[+-]' \
        | grep -vE '^(\+\+\+|---) ' \
        | grep -qvE '^[+-][[:space:]]*"version":'; then
        log "Bot recreate needed: dependency manifests changed since ${sha:0:7}"
        return 1
    fi

    log "Bot sources and config unchanged since ${sha:0:7}"
}

# Prints "schema_changed" unless the running bot's commit and DEPLOYED_SHA
# have the same prisma/migrations tree. Only a migration changes the database
# the old bot keeps using during the swap; an edit to schema.prisma alone (a
# field dropped from the model while the column stays, as in #3649) does not,
# and counting it skipped the per-server handover of v2.107.0. Unknown counts
# as changed, so the bot is recreated.
bot_schema_state() {
    local sha
    sha=$(docker inspect lucky-bot --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
        | sed -n 's/^COMMIT_SHA=//p' | head -1)
    if [[ "$sha" =~ ^[0-9a-fA-F]{7,40}$ && -n "$DEPLOYED_SHA" ]] \
        && git -C "$DEPLOY_DIR" diff --quiet "$sha" "$DEPLOYED_SHA" -- prisma/migrations 2>/dev/null; then
        return 0
    fi
    echo schema_changed
}

# Auto-rollback: when a deploy fails its health checks, redeploy the last SHA
# that was known healthy (recorded in LAST_GOOD_FILE) and re-check. Returns 0 if
# the rollback target is healthy (DEPLOYED_SHA is then repointed at it), 1 if no
# usable target exists or the rollback target is also unhealthy.
attempt_rollback() {
    local reason="$1"
    local last_good=""
    [[ -f "$LAST_GOOD_FILE" ]] && last_good=$(cat "$LAST_GOOD_FILE" 2>/dev/null || true)

    if [[ -z "$last_good" || "$last_good" == "$DEPLOYED_SHA" ]]; then
        log "ROLLBACK: no distinct last-good SHA available (last_good='${last_good:-none}')"
        notify 16711680 "Deploy Failed" "$reason (no rollback target available)"
        return 1
    fi

    log "AUTO-ROLLBACK: ${DEPLOYED_SHA} failed ($reason); reverting to last-good ${last_good}"
    # Mark the failed SHA's commit status before repointing DEPLOYED_SHA.
    post_deploy_status "failure" "Auto-rolled back to ${last_good} after failed health checks"
    notify 16753920 "Auto-rollback" "Deploy of ${DEPLOYED_SHA} failed ($reason); reverting to ${last_good}"

    # Registry images are tagged with the 7-char short SHA, so pin to that.
    export IMAGE_TAG="${last_good:0:7}"
    if ! docker_compose pull bot backend frontend nginx; then
        log "ROLLBACK ERROR: could not pull last-good images (${last_good})"
        notify 16711680 "Rollback Failed" "Could not pull ${last_good} images — manual intervention required"
        return 1
    fi
    # render is optional on rollback: a last-good SHA older than the render
    # service has no render image. Keep the running render container as is and
    # roll back the rest rather than aborting.
    local rollback_services="bot backend frontend nginx"
    if docker_compose pull render; then
        rollback_services="$rollback_services render"
        unset ROLLBACK_SKIP_RENDER
    elif ! render_optional_for_sha "$last_good"; then
        log "ROLLBACK ERROR: could not pull render image for ${IMAGE_TAG} and ${last_good} includes render"
        notify 16711680 "Rollback Failed" "Could not pull render image for ${last_good} — manual intervention required"
        return 1
    else
        log "ROLLBACK WARN: could not pull render image for ${IMAGE_TAG}; leaving running render container untouched"
        export ROLLBACK_SKIP_RENDER=1
    fi
    # shellcheck disable=SC2086  # intentional word splitting of the service list
    docker_compose up -d --remove-orphans --no-deps $rollback_services

    if run_health_checks; then
        log "Rollback to ${last_good} is healthy"
        notify 65280 "Rolled Back" "Now running last-good ${last_good}"
        DEPLOYED_SHA="$last_good"
        return 0
    fi

    phase_flush
    log "ROLLBACK ERROR: last-good ${last_good} is ALSO unhealthy — manual intervention required"
    notify 16711680 "Rollback Failed" "${last_good} also unhealthy — manual intervention required"
    return 1
}

if [[ -z "$EXPECTED_SECRET" ]]; then
    log "ERROR: DEPLOY_WEBHOOK_SECRET not configured"
    exit 1
fi

if [[ "$RECEIVED_SECRET" != "$EXPECTED_SECRET" ]]; then
    log "ERROR: invalid webhook secret"
    exit 1
fi

# SHA-pinned deploy: run the :<sha> image tag the caller asked for. When no SHA
# is supplied (e.g. a manual call) fall back to :latest for backward compatibility.
# Registry images are tagged with the 7-char short SHA (docker/metadata-action
# type=sha), so pin to that — the full 40-char SHA would miss the pull and (per
# the pull guard below) abort instead of silently shipping rebuilt current code.
if [[ -n "$DEPLOY_SHA" ]]; then
    export IMAGE_TAG="${DEPLOY_SHA:0:7}"
    log "Deploying pinned image tag: $IMAGE_TAG (from $DEPLOY_SHA)"
else
    # docker-compose.yml has no IMAGE_TAG default (#3017); an unpinned deploy
    # asks for :latest explicitly.
    export IMAGE_TAG="${IMAGE_TAG:-latest}"
fi

incoming_sha=""
if git -C "$DEPLOY_DIR" fetch origin main 2>/dev/null; then
    incoming_sha=$(git -C "$DEPLOY_DIR" rev-parse FETCH_HEAD 2>/dev/null || true)
fi

if ! acquire_lock; then
    log "ERROR: LOCK_CONTENTION (another deploy is already running)"
    if [[ -n "$GITHUB_DEPLOY_STATUS_TOKEN" && -n "$incoming_sha" ]]; then
        post_json \
            "https://api.github.com/repos/${GITHUB_REPO}/statuses/${incoming_sha}" \
            '{"state":"error","description":"Deploy skipped — another deploy in progress","context":"homelab-deploy"}' \
            "$GITHUB_DEPLOY_STATUS_TOKEN"
        log "INFO: posted error status for ${incoming_sha}"
    fi
    notify 16711680 "Deploy Skipped" "Another deploy is already in progress"
    exit 1
fi
_on_exit() { rm -rf "$LOCK_DIR" 2>/dev/null || true; phase_flush; log "phase=total seconds=$(( $(date +%s) - DEPLOY_T0 ))"; post_deploy_status "$DEPLOY_FINAL_STATE" "$DEPLOY_FINAL_DESC"; }
trap _on_exit EXIT

COMPOSE_WORKDIR="$(resolve_compose_workdir)"
CLOUDFLARED_CONFIG_DIR="$(resolve_cloudflared_config_dir)"
POSTGRES_PASSWORD_EFFECTIVE="$(resolve_postgres_password)"

if [[ -z "$POSTGRES_PASSWORD_EFFECTIVE" ]]; then
    log "ERROR: POSTGRES_PASSWORD is required"
    notify 16711680 "Deploy Failed" "POSTGRES_PASSWORD is required"
    exit 1
fi

export POSTGRES_PASSWORD="$POSTGRES_PASSWORD_EFFECTIVE"
export CLOUDFLARED_CONFIG_DIR

log "Using CLOUDFLARED_CONFIG_DIR=$CLOUDFLARED_CONFIG_DIR"

cd "$DEPLOY_DIR"
git config --global --add safe.directory "$DEPLOY_DIR"

notify 16776960 "Deploy Started" "Pulling latest changes and rebuilding..."

# Resolve the image tag BEFORE the checkout is reset (#3073): an infra-only
# commit has no :<sha> images, so reuse the newest ancestor tag when no image
# input changed, and abort while the prod checkout is still untouched otherwise.
if [[ -n "$DEPLOY_SHA" ]]; then
    if [[ -f "$SCRIPT_DIR/deploy/resolve-image-tag.sh" ]]; then
        # shellcheck source=deploy/resolve-image-tag.sh
        source "$SCRIPT_DIR/deploy/resolve-image-tag.sh"
        git fetch origin main >/dev/null 2>&1 || log "WARN: git fetch origin main failed before tag resolution"
        if ! _resolved_tag="$(resolve_image_tag "$DEPLOY_DIR" "$DEPLOY_SHA")"; then
            log "ERROR: no usable image tag for $DEPLOY_SHA; checkout left untouched"
            # Let the EXIT trap post the failed homelab-deploy commit status.
            DEPLOYED_SHA="$DEPLOY_SHA"
            notify 16711680 "Deploy Failed" "No image tag found for ${DEPLOY_SHA:0:7} or a safe ancestor"
            exit 1
        fi
        if [[ "$_resolved_tag" != "$IMAGE_TAG" ]]; then
            log "No images for $IMAGE_TAG (infra-only commit); deploying ancestor image tag $_resolved_tag"
            export IMAGE_TAG="$_resolved_tag"
        fi
    else
        log "WARN: resolve-image-tag.sh missing; skipping image tag resolution"
    fi
fi

log "Synchronizing checkout with origin/main..."
phase_start checkout_sync
if ! sync_checkout_to_origin_main; then
    log "ERROR: CHECKOUT_RECOVERY_FAILED (unable to prepare clean checkout)"
    notify 16711680 "Deploy Failed" "Checkout recovery failed"
    exit 1
fi
phase_end checkout_sync

reexec_if_script_changed

# Bot drain (#2872): keep the bot up while people listen. Sourced after the
# checkout sync so the helpers match this checkout.
_bot_drain_available=false
if [[ -f "$SCRIPT_DIR/deploy/bot-drain.sh" ]]; then
    # shellcheck source=deploy/bot-drain.sh
    source "$SCRIPT_DIR/deploy/bot-drain.sh"
    _bot_drain_available=true
fi

# Both Prometheus containers read alert rules from this checkout and reread
# them only on reload: the homelab one (recap-*.rules.yml, homelab#476) and
# lucky-prometheus from the observability profile. Best-effort: absent
# containers are skipped.
for prom in prometheus lucky-prometheus; do
    if docker kill -s HUP "$prom" >/dev/null 2>&1; then
        log "Sent reload signal to $prom (a rule file it rejects keeps the old rules; check its logs)"
    fi
done

DEPLOYED_SHA="${DEPLOY_SHA:-$(git -C "$DEPLOY_DIR" rev-parse HEAD 2>/dev/null || true)}"
post_deploy_status "pending" "Deploy in progress"

# Rebuild webhook early: after git pull lands new hooks.json/Dockerfile but
# BEFORE the long build/migrate/rollout phase. The -V flag renews anonymous
# volumes so the COPY'd hooks.json from the Dockerfile takes effect.
#
# IMPORTANT: Skip if we're running INSIDE the webhook container (detected by
# /.dockerenv + hostname matching the webhook container ID). Rebuilding from
# inside kills our own process. The webhook will be rebuilt on the NEXT deploy.
if [[ -f /.dockerenv ]] && \
   docker inspect lucky-webhook --format '{{.Id}}' 2>/dev/null | grep -q "$(hostname)"; then
    log "Skipping webhook rebuild (running inside webhook container)"
    # The sync above replaced deploy/hooks.json with a new file. webhook's
    # -hotreload loses its watch on a delete+create and keeps the old hooks,
    # so a hooks.json change (like the force-bot-restart header) never took
    # effect. SIGHUP makes webhook reload its hooks without restarting, so
    # this deploy keeps running and the next one uses the new hooks.
    if docker kill --signal=HUP lucky-webhook >/dev/null 2>&1; then
        log "Webhook hooks reloaded (SIGHUP)"
    else
        log "WARN: could not signal the webhook to reload hooks.json"
    fi
else
    log "Rebuilding webhook container (early, before app build)..."
    phase_start webhook_rebuild
    if docker_compose build --no-cache webhook 2>/dev/null; then
        docker_compose up -d -V --force-recreate --no-deps webhook 2>/dev/null || true
        log "Webhook container rebuilt successfully"
    else
        log "WARN: Webhook rebuild failed (non-fatal, will retry next deploy)"
    fi
    phase_end webhook_rebuild
fi

log "Pulling images..."
phase_start image_pull
# Render is optional only when the target commit predates the render service
# (no packages/render/Cargo.toml in it); then it is pulled separately. Every
# other deploy, pinned or not, keeps render mandatory.
_app_services="bot backend frontend nginx render"
_render_optional=false
if render_optional_for_sha "$DEPLOY_SHA"; then
    _render_optional=true
    _app_services="bot backend frontend nginx"
fi
# shellcheck disable=SC2086  # intentional word splitting of the service list
if ! docker_compose pull $_app_services; then
    if [[ -n "$DEPLOY_SHA" ]]; then
        # A pinned/rollback deploy MUST run the requested image. Building from the
        # current checkout would silently ship different code under the pinned
        # tag (the exact failure mode that broke the first rollback trial).
        log "ERROR: pull of pinned tag $IMAGE_TAG failed — refusing to build current source under a pinned tag"
        notify 16711680 "Deploy Failed" "Pinned image $IMAGE_TAG not found in registry"
        exit 1
    fi
    log "WARN: Pull failed, falling back to local build..."
    _build_commit_sha=$(git -C "$DEPLOY_DIR" rev-parse HEAD 2>/dev/null || echo "")
    if ! docker_compose build --parallel \
            --build-arg "COMMIT_SHA=${_build_commit_sha}" \
            bot backend frontend nginx render; then
        notify 16711680 "Deploy Failed" "Docker build failed"
        exit 1
    fi
fi

if [[ "$_render_optional" == "true" ]]; then
    if docker_compose pull render; then
        _app_services="$_app_services render"
        unset ROLLBACK_SKIP_RENDER
    else
        log "WARN: could not pull render image for ${IMAGE_TAG}; leaving running render container untouched"
        export ROLLBACK_SKIP_RENDER=1
    fi
fi

phase_end image_pull

# Leave the bot (and its voice sessions) alone on releases that do not touch it.
_bot_skip_recreate=false
if bot_recreate_skippable; then
    _bot_skip_recreate=true
fi

log "Starting database services..."
phase_start db_up
docker_compose up -d postgres redis
phase_end db_up

log "Waiting for PostgreSQL to accept connections..."
phase_start pg_wait
if ! wait_for_postgres_ready "PostgreSQL"; then
    log "ERROR: DATABASE_NOT_READY (postgres failed to become ready)"
    notify 16711680 "Deploy Failed" "PostgreSQL did not become ready before migration timeout"
    exit 1
fi
phase_end pg_wait

log "Running database migrations..."
phase_start migrate_deploy
if ! docker_compose run --rm --no-deps backend \
    sh -lc "node_modules/.bin/prisma migrate deploy --config prisma/prisma.config.ts --schema prisma/schema.prisma"; then
    log "ERROR: MIGRATION_FAILED (prisma migrate deploy)"
    notify 16711680 "Deploy Failed" "Database migration failed"
    exit 1
fi
phase_end migrate_deploy

log "Checking migration status..."
phase_start migrate_status
if ! docker_compose run --rm --no-deps backend \
    sh -lc "node_modules/.bin/prisma migrate status --config prisma/prisma.config.ts --schema prisma/schema.prisma"; then
    log "ERROR: MIGRATION_FAILED (prisma migrate status)"
    notify 16711680 "Deploy Failed" "Database migration status guard failed"
    exit 1
fi
phase_end migrate_status

relation_guard_script=$(
    cat <<'NODE'
import { verifyRequiredDatabaseRelations } from '@lucky/shared/utils'

try {
    await verifyRequiredDatabaseRelations()
    console.log('DB schema guard passed')
} catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(message)
    process.exit(1)
}
NODE
)

log "Verifying required database relations..."
phase_start relation_guard
if ! docker_compose run --rm --no-deps backend \
    node --input-type=module -e "$relation_guard_script"; then
    log "ERROR: RUNTIME_PRECHECK_FAILED (required relation verification)"
    notify 16711680 "Deploy Failed" "Database relation guard failed"
    exit 1
fi
phase_end relation_guard

# Refresh the Grafana read-only grants so a table a migration just created gets
# its column grant (#3295). Without the password variable the script only
# touches grants of an existing grafana_ro. Dashboards are not worth failing a
# deploy over, so a failure only logs. The policy DDL needs an exclusive table
# lock: the timeouts make a busy table fail fast instead of stalling the deploy.
log "Refreshing grafana_ro grants..."
if ! docker_compose exec -T -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=60s" postgres \
    sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -1 -q' \
    <"$DEPLOY_DIR/observability/postgres/grafana-ro.sql"; then
    log "WARN: grafana_ro grant refresh failed; Grafana Postgres panels may show permission errors"
fi

# Containers this script does not recreate keep whatever network they were
# created on, so they lose sight of nginx when the compose network changes
# (lucky_lucky-network -> lucky-network broke the tunnel and the deploy
# webhook, #2468). Attach them to nginx's network under their compose
# service name, which is what nginx and the tunnel config resolve.
ensure_on_lucky_network() {
    local container="$1" alias="$2"
    if [[ -z "$(docker inspect -f '{{if index .NetworkSettings.Networks "lucky-network"}}attached{{end}}' "$container")" ]]; then
        docker network connect --alias "$alias" lucky-network "$container"
        log "$container attached to lucky-network"
    fi
}

# The bot needs a recreate: wait for its listeners instead of cutting them
# off (#2872). Decided right before the rollout, so someone who started
# listening during the migrations counts. Only a running, healthy bot is left
# in place; a deferred bot is recreated by a detached watcher once the deploy
# has finished. A watcher from an earlier deploy is stopped only here, so a
# deploy that fails before the rollout leaves it running.
_bot_deferred=false
if [[ "$_bot_drain_available" == "true" ]]; then
    bot_drain_cancel
    if [[ "$_bot_skip_recreate" == "true" ]]; then
        bot_drain_clear
    elif [[ "$(docker inspect lucky-bot --format '{{.State.Health.Status}}' 2>/dev/null || true)" == "healthy" ]]; then
        bot_drain_decide "$(bot_schema_state)"
        if [[ "$BOT_DRAIN_DECISION" == "defer" ]]; then
            _bot_skip_recreate=true
            _bot_deferred=true
            notify 16776960 "Bot Restart Deferred" "${BOT_DRAIN_LISTENERS} ${BOT_DRAIN_WAITING}; the bot restarts when they finish (up to ${BOT_DRAIN_CAP_MINUTES} min)"
        else
            bot_drain_clear
            if [[ -n "$BOT_DRAIN_LISTENERS" && "$BOT_DRAIN_LISTENERS" != "0" ]]; then
                notify 16753920 "Bot Restart" "Restarting the bot with ${BOT_DRAIN_LISTENERS} ${BOT_DRAIN_WAITING}"
            fi
        fi
    else
        bot_drain_clear
    fi
fi

log "Rolling out services..."
phase_start rollout
# A running bot that supports it hands over to a standby on the new image
# instead of being recreated in place (bot-drain.sh bot_handover): the
# listeners hear a voice join instead of a whole boot.
_bot_via_handover=false
if [[ "$_bot_skip_recreate" != "true" && "$_bot_drain_available" == "true" ]] \
    && [[ "$(docker inspect lucky-bot --format '{{.State.Health.Status}}' 2>/dev/null || true)" == "healthy" ]] \
    && bot_handover_supported; then
    _bot_via_handover=true
fi
_rollout_services=""
for _svc in $_app_services; do
    if [[ "$_svc" == "bot" && "$_bot_skip_recreate" == "true" ]]; then
        log "Rollout: skipping bot container (bot unchanged)"
        continue
    fi
    if [[ "$_svc" == "bot" && "$_bot_via_handover" == "true" ]]; then
        continue
    fi
    _rollout_services="${_rollout_services:+$_rollout_services }$_svc"
done
# shellcheck disable=SC2086  # intentional word splitting of the service list
docker_compose up -d --remove-orphans --no-deps $_rollout_services postgres redis
if [[ "$_bot_via_handover" == "true" ]]; then
    phase_start bot_handover
    _handover_rc=0
    bot_handover || _handover_rc=$?
    phase_end bot_handover
    # 1: the standby failed and the old bot runs again on the old image. The
    # deploy must not pass its health checks on that bot: recreate in place.
    if [[ $_handover_rc -eq 1 ]]; then
        log "Bot handover failed; recreating the bot in place"
    fi
    if [[ $_handover_rc -ne 0 ]]; then
        docker_compose up -d --no-deps bot
    fi
fi
phase_end rollout

# po_token sidecar (ADR 2026-06-18, amendment 2026-11-20). Best-effort and
# no-deps: the bot extracts without a PO token when it is down, so a failure
# here warns and never fails or rolls back the deploy. A no-op when the
# running container already matches the compose definition. Skipped when the
# compose-resolved YTDLP_POT_PROVIDER_URL is empty (the opt-out).
if docker_compose config 2>/dev/null | grep -qE '^[[:space:]]+YTDLP_POT_PROVIDER_URL: [^"]'; then
    if ! docker_compose up -d --no-deps bgutil-pot >/dev/null 2>&1; then
        log "WARN: Could not start bgutil-pot (PO token sidecar); yt-dlp runs without a PO token"
    fi
else
    log "PO token provider disabled (YTDLP_POT_PROVIDER_URL empty); not starting bgutil-pot"
fi

# The webhook runs this script, so it is never recreated here; nginx proxies
# /webhook/ to it by service name.
if docker ps --format '{{.Names}}' | grep -qx "lucky-webhook"; then
    ensure_on_lucky_network lucky-webhook webhook
fi

if ! verify_cloudflared_config "$CLOUDFLARED_CONFIG_DIR"; then
    print_targeted_logs
    notify 16711680 "Deploy Failed" "Runtime precheck failed (cloudflared config)"
    exit 1
fi

log "Restarting Cloudflare tunnel..."
phase_start tunnel_restart
if docker_compose --profile tunnel up -d cloudflared >/dev/null 2>&1; then
    log "Cloudflare tunnel restarted via compose profile"
elif docker ps --format '{{.Names}}' | grep -qx "lucky-tunnel"; then
    ensure_on_lucky_network lucky-tunnel cloudflared
    docker restart lucky-tunnel >/dev/null
    log "Cloudflare tunnel restarted via container restart"
else
    log "WARN: Could not restart cloudflared (service unavailable)"
fi
phase_end tunnel_restart

phase_start health_checks
_health_rc=0
run_health_checks || _health_rc=$?
phase_end health_checks
[[ "$_health_rc" -eq 0 ]] || phase_flush
if [[ "$_health_rc" -eq 0 ]]; then
    # Record the rollback target for future failed deploys as the RUNNING image's
    # baked COMMIT_SHA — not git HEAD. git HEAD drifts from the deployed image on
    # commits that don't touch build paths (packages/prisma/Dockerfile/nginx/
    # package.json), since those don't build new images; recording such a HEAD points
    # attempt_rollback at a :<sha> tag that doesn't exist. The image's COMMIT_SHA is
    # always registry-backed. Read via `docker inspect` (daemon metadata), so it
    # resolves even if the container process is unhealthy. Empty read -> keep the
    # prior last-good rather than clobber a valid target.
    # See decisions/2026-06-05-rollback-last-good-from-image-commit-sha.md
    if [[ -n "$DEPLOYED_SHA" ]]; then
        # A skipped bot still carries an older release's COMMIT_SHA; the backend
        # was recreated from this deploy's images, so read it there instead.
        _last_good_container=lucky-bot
        if [[ "$_bot_skip_recreate" == "true" ]]; then
            _last_good_container=lucky-backend
        fi
        _last_good_sha=$(docker inspect "$_last_good_container" \
            --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
            | sed -n 's/^COMMIT_SHA=//p' | head -1)
        # Only persist a well-formed git SHA (7-40 hex). A malformed value would
        # reintroduce the very bug this guards against — rollback targeting a
        # :<sha> tag that doesn't exist — so reject it and keep the prior last-good.
        if [[ "$_last_good_sha" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
            printf '%s\n' "$_last_good_sha" >"$LAST_GOOD_FILE" 2>/dev/null \
                || log "WARN: could not record last-good SHA to $LAST_GOOD_FILE"
        elif [[ -n "$_last_good_sha" ]]; then
            log "WARN: malformed COMMIT_SHA '$_last_good_sha' from $_last_good_container; keeping prior last-good"
        else
            log "WARN: could not read COMMIT_SHA from $_last_good_container; keeping prior last-good"
        fi
    fi

    log "Pruning old images..."
    docker image prune -f --filter "until=24h"

    DEPLOY_FINAL_STATE="success"
    DEPLOY_FINAL_DESC="All services healthy"
    if [[ "$_bot_deferred" == "true" ]]; then
        DEPLOY_FINAL_DESC="All services healthy; bot restart waits for listeners"
        # Detached and outside the deploy lock; it takes the lock itself
        # before recreating the bot. A later deploy stops it.
        ( bot_drain_watch ) </dev/null >>/tmp/lucky-bot-drain.log 2>&1 &
        disown 2>/dev/null || true
        log "Bot drain watcher launched (log: /tmp/lucky-bot-drain.log)"
    fi
    log "Deploy complete!"
    notify 65280 "Deploy Successful" "$DEPLOY_FINAL_DESC"
elif attempt_rollback "health checks failed"; then
    # Service restored on the last-good version; the failed SHA already received
    # a failure status inside attempt_rollback, and DEPLOYED_SHA now points at
    # the healthy rollback target (the EXIT trap posts success for it).
    DEPLOY_FINAL_STATE="success"
    DEPLOY_FINAL_DESC="Auto-rolled back to ${DEPLOYED_SHA} after failed deploy"
    # The rollback recreated the bot, so nothing is waiting anymore.
    [[ "$_bot_drain_available" == "true" ]] && bot_drain_clear
    log "Deploy failed; auto-rollback restored service on ${DEPLOYED_SHA}"
else
    DEPLOY_FINAL_STATE="failure"
    DEPLOY_FINAL_DESC="Deploy failed and rollback unavailable"
    exit 1
fi
