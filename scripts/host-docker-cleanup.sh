#!/usr/bin/env bash
# host-docker-cleanup.sh: free Docker disk on the prod host without touching
# anything a running container or a recent rollback needs.
#
# Removes, every run:
#   - images not used by any container AND created more than KEEP_HOURS ago
#     (default 168 h = 7 days, so the images of last week's deploys stay
#     on disk and a rollback does not have to pull them again);
#   - build cache older than KEEP_HOURS.
# Never removes: containers, volumes, networks, or the image of any container
# (running or stopped). The image named in ~/Lucky/.deploy-last-good-sha is
# always kept, whatever its age.
#
# Reports:
#   - one syslog line (tag docker-cleanup), which promtail ships to Loki;
#   - node_exporter textfile metrics, when the textfile dir is writable
#     (directly or via passwordless sudo):
#       host_docker_cleanup_last_run_timestamp_seconds
#       host_docker_cleanup_reclaimed_bytes
#       host_docker_cleanup_success
#
# Cron (crontab -e as the deploy user), daily at 04:30 host time:
#   30 4 * * * $HOME/homelab/scripts/maintenance/hc-run.sh docker-cleanup -- $HOME/Lucky/scripts/host-docker-cleanup.sh >> $HOME/homelab/logs/docker-cleanup.log 2>&1
#
# Env: KEEP_HOURS (default 168), DOCKER_ROOT (default /var/lib/docker),
#      TEXTFILE_DIR (default /var/lib/node_exporter/textfile), DRY_RUN=1 to only report.
set -euo pipefail

KEEP_HOURS="${KEEP_HOURS:-168}"
DOCKER_ROOT="${DOCKER_ROOT:-/var/lib/docker}"
TEXTFILE_DIR="${TEXTFILE_DIR:-/var/lib/node_exporter/textfile}"
LAST_GOOD_FILE="${LAST_GOOD_FILE:-$HOME/Lucky/.deploy-last-good-sha}"

avail_bytes() { df --output=avail -B1 "$DOCKER_ROOT" | tail -1 | tr -d ' '; }

write_metrics() {
    local success="$1" reclaimed="$2"
    local body
    body="# HELP host_docker_cleanup_last_run_timestamp_seconds Last run of host-docker-cleanup.sh.
# TYPE host_docker_cleanup_last_run_timestamp_seconds gauge
host_docker_cleanup_last_run_timestamp_seconds $(date +%s)
# HELP host_docker_cleanup_reclaimed_bytes Disk freed on the Docker volume by the last run.
# TYPE host_docker_cleanup_reclaimed_bytes gauge
host_docker_cleanup_reclaimed_bytes ${reclaimed}
# HELP host_docker_cleanup_success 1 if the last run finished without error.
# TYPE host_docker_cleanup_success gauge
host_docker_cleanup_success ${success}"
    local target="$TEXTFILE_DIR/host-docker-cleanup.prom"
    if [ -w "$TEXTFILE_DIR" ]; then
        printf '%s\n' "$body" > "$target.tmp" && mv "$target.tmp" "$target"
    elif sudo -n true 2>/dev/null; then
        printf '%s\n' "$body" | sudo -n tee "$target.tmp" > /dev/null && sudo -n mv "$target.tmp" "$target"
    fi
}

before=$(avail_bytes)
status=0

# Pin the last good release so it survives even when it is older than KEEP_HOURS
# and no container runs it (after a failed deploy, for instance).
pinned=()
if [ -f "$LAST_GOOD_FILE" ]; then
    sha=$(cut -c1-7 "$LAST_GOOD_FILE")
    while IFS= read -r img; do pinned+=("$img"); done < <(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E ":${sha}\$" || true)
fi
for img in "${pinned[@]}"; do
    docker container create --name "cleanup-pin-${RANDOM}" --label cleanup-pin=1 "$img" true > /dev/null 2>&1 || true
done

if [ "${DRY_RUN:-0}" = "1" ]; then
    docker image ls --filter dangling=false --format '{{.Repository}}:{{.Tag}} {{.CreatedSince}} {{.Size}}'
else
    docker image prune --all --force --filter "until=${KEEP_HOURS}h" > /dev/null || status=$?
    docker builder prune --force --filter "until=${KEEP_HOURS}h" > /dev/null || status=$?
fi

# Remove the placeholder containers that pinned the last good images.
docker ps -aq --filter label=cleanup-pin=1 | xargs -r docker rm > /dev/null 2>&1 || true

after=$(avail_bytes)
reclaimed=$(( after > before ? after - before : 0 ))
success=$(( status == 0 ? 1 : 0 ))
msg="docker-cleanup: reclaimed $((reclaimed / 1024 / 1024)) MiB, $((after / 1024 / 1024 / 1024)) GiB free on $DOCKER_ROOT, kept ${#pinned[@]} last-good image(s), keep ${KEEP_HOURS}h, status ${status}"
echo "$(date -u +%FT%TZ) $msg"
logger -t docker-cleanup "$msg" 2>/dev/null || true
write_metrics "$success" "$reclaimed" || true
exit "$status"
