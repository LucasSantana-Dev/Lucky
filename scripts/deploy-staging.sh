#!/usr/bin/env bash
# Staging deploy — builds + runs the isolated `lucky-staging` stack from an
# arbitrary branch/ref so a frontend/dashboard change can be visually verified
# at https://lucky-staging.lucassantana.tech before it merges to main.
#
# Invoked by the homelab webhook (deploy/hooks.json → deploy-staging hook) with:
#   $1 = X-Deploy-Ref        (branch name or commit SHA to deploy)
#   DEPLOY_RECEIVED_SECRET env var (the caller's X-Webhook-Secret header)
#   DEPLOY_WEBHOOK_SECRET env var (the expected secret, from the container env)
#
# Self-contained on purpose: it must NEVER reuse prod's deploy.sh (which resets
# the prod checkout to origin/main and restarts prod services). This script
# operates only inside STAGING_DIR with the staging compose project.
set -euo pipefail

LOG_PREFIX="[deploy-staging]"
log() { echo "$LOG_PREFIX $(date '+%H:%M:%S') $1"; }

DEPLOY_REF="${1:-main}"

STAGING_DIR="${STAGING_DIR:-/home/luk-server/lucky-staging}"
# Staging INFRA (compose) comes from the prod checkout (always main) so ANY
# target branch can be staged even if it predates this file. The app SOURCE for
# the build comes from STAGING_DIR via --project-directory.
COMPOSE_FILE="${STAGING_COMPOSE_FILE:-/home/luk-server/Lucky/docker-compose.staging.yml}"
ENV_FILE=".env.staging"
PROJECT="lucky-staging"
HEALTH_PORT="${NGINX_PORT:-8093}"
# Health-check via the host IP, not localhost: this runs inside the webhook
# container, whose localhost is NOT the host where the staging nginx port is
# published. The host IP is reachable from the container's network.
HEALTH_HOST="${STAGING_HOST_IP:-100.95.204.103}"

# --- secret gate ---------------------------------------------------------------
# The expected secret comes from the webhook container's environment; the
# caller's header arrives separately as DEPLOY_RECEIVED_SECRET, so a request can
# never supply the value it is checked against.
if [[ -z "${DEPLOY_WEBHOOK_SECRET:-}" ]]; then
    log "ERROR: DEPLOY_WEBHOOK_SECRET not set in environment"
    exit 1
fi
if [[ "${DEPLOY_RECEIVED_SECRET:-}" != "$DEPLOY_WEBHOOK_SECRET" ]]; then
    log "ERROR: invalid webhook secret"
    exit 1
fi

# --- single-flight lock --------------------------------------------------------
LOCK_DIR="${STAGING_DEPLOY_LOCK_DIR:-/tmp/lucky-staging-deploy.lock}"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
    log "ERROR: another staging deploy is in progress ($LOCK_DIR) — aborting"
    exit 1
fi
trap 'rm -rf "$LOCK_DIR" 2>/dev/null || true' EXIT

dc() {
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" \
        --project-directory "$STAGING_DIR" --env-file "$STAGING_DIR/$ENV_FILE" "$@"
}

# --- checkout the requested ref ------------------------------------------------
if [[ ! -d "$STAGING_DIR/.git" ]]; then
    log "ERROR: staging checkout missing at $STAGING_DIR (clone the repo there first)"
    exit 1
fi
cd "$STAGING_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
    log "ERROR: $STAGING_DIR/$ENV_FILE missing (host-managed staging env)"
    exit 1
fi

log "Fetching + checking out ref: $DEPLOY_REF"
# This runs inside the webhook container, whose git user differs from the
# bind-mounted checkout's owner (luk-server); without this, git aborts with
# "detected dubious ownership in repository".
git config --global --add safe.directory "$STAGING_DIR" 2>/dev/null || true
git fetch --prune --quiet origin
# Resolve the ref to a concrete SHA (works for branch names or SHAs).
RESOLVED_SHA="$(git rev-parse --verify --quiet "origin/$DEPLOY_REF^{commit}" \
    || git rev-parse --verify --quiet "$DEPLOY_REF^{commit}" || true)"
if [[ -z "$RESOLVED_SHA" ]]; then
    log "ERROR: could not resolve ref '$DEPLOY_REF' to a commit"
    exit 1
fi
git checkout --quiet --force --detach "$RESOLVED_SHA"
log "Checked out $DEPLOY_REF -> ${RESOLVED_SHA:0:7}"
export IMAGE_TAG="staging-${RESOLVED_SHA:0:7}"

# --- test bot gating -----------------------------------------------------------
# The staging bot is opt-in: only build/run it when a dedicated test-app token
# is configured, so this stack never crash-loops on a missing token and never
# logs in with the production token. Grep runs on the homelab at deploy time.
SERVICES="backend frontend nginx"
if grep -qE '^STAGING_DISCORD_TOKEN=.+' "$STAGING_DIR/$ENV_FILE" 2>/dev/null; then
    SERVICES="$SERVICES bot"
    log "STAGING_DISCORD_TOKEN present — including the test bot."
else
    log "STAGING_DISCORD_TOKEN absent — skipping the test bot (set it in $ENV_FILE to enable)."
    # Omitting `bot` from the up set does NOT stop an already-running one
    # (--remove-orphans only removes services absent from the compose file),
    # so explicitly tear it down when the token has been removed.
    dc rm -sf bot 2>/dev/null || true
fi

# --- build (locally; CI only builds main images) -------------------------------
log "Building staging images ($SERVICES)..."
if ! dc build $SERVICES; then
    log "ERROR: BUILD_FAILED"
    exit 1
fi

# --- data services + migrations ------------------------------------------------
log "Starting postgres + redis..."
dc up -d postgres redis

log "Waiting for postgres..."
for _ in $(seq 1 30); do
    if dc exec -T postgres pg_isready -U discordbot -d discordbot >/dev/null 2>&1; then break; fi
    sleep 2
done

log "Running database migrations (staging DB)..."
if ! dc run --rm --no-deps backend \
    sh -lc "node_modules/.bin/prisma migrate deploy --config prisma/prisma.config.ts --schema prisma/schema.prisma"; then
    log "ERROR: MIGRATION_FAILED"
    exit 1
fi

# --- roll out ------------------------------------------------------------------
log "Rolling out staging services ($SERVICES)..."
dc up -d --remove-orphans $SERVICES

# Routing is via the published HOST PORT: the production cloudflared tunnel's
# remote ingress routes lucky-staging.* -> http://100.95.204.103:8093 (this nginx's
# host port). Deliberately NOT attached to the tunnel's docker network — the
# staging nginx service is named `nginx`, so sharing the tunnel's network would
# make the `nginx` alias ambiguous between prod and staging and could misroute
# production traffic. The host port is reachable from the tunnel's network, so
# nothing to wire here.

# --- health check --------------------------------------------------------------
log "Health-checking staging (http://${HEALTH_HOST}:${HEALTH_PORT})..."
ok=""
for _ in $(seq 1 30); do
    if wget -q -O /dev/null --timeout=4 "http://${HEALTH_HOST}:${HEALTH_PORT}/api/health" 2>/dev/null; then
        ok="1"; break
    fi
    sleep 3
done
if [[ -z "$ok" ]]; then
    log "ERROR: HEALTH_FAILED — staging API did not become ready"
    dc ps
    dc logs --tail=60 --no-color backend nginx || true
    exit 1
fi

# Verify the OAuth contract endpoint too (the dashboard depends on it).
if ! wget -q -O /dev/null --timeout=4 "http://${HEALTH_HOST}:${HEALTH_PORT}/api/health/auth-config" 2>/dev/null; then
    log "WARN: auth-config endpoint not ready (dashboard login may fail)"
fi

log "STAGING DEPLOY OK — ${DEPLOY_REF} (${RESOLVED_SHA:0:7}) live at https://lucky-staging.lucassantana.tech"
