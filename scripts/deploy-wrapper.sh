#!/bin/bash
# Async wrapper for deploy.sh — returns immediately while deploy runs in background.
# The almir/webhook binary blocks until the execute-command completes; this wrapper
# exits in <1s so the CI curl never times out, while the real deploy.sh runs detached.
set -euo pipefail

# Validate the call first. deploy.sh validates it too.
if [[ -z "${DEPLOY_WEBHOOK_SECRET:-}" || "${1:-}" != "${DEPLOY_WEBHOOK_SECRET:-}" ]]; then
    echo "[deploy-wrapper] ERROR: request refused"
    exit 1
fi

DEPLOY_DIR="${DEPLOY_DIR:-/repo}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEPLOY_SCRIPT="$SCRIPT_DIR/deploy.sh"
# The override is for tests. hooks.json does not pass it from a request.
LOG_FILE="${LUCKY_DEPLOY_LOG_FILE:-/tmp/lucky-deploy.log}"

if [[ ! -x "$DEPLOY_SCRIPT" ]]; then
    echo "[deploy-wrapper] ERROR: $DEPLOY_SCRIPT is not executable"
    exit 1
fi

# Launch the real deploy detached from this process.
# stdout/stderr go to a log file so webhook doesn't try to capture them.
# One log holds all runs, split by the line below. The SHA comes from a request
# header, so it keeps only hex characters.
SHA="${2:-}"
SHA="${SHA//[^0-9a-fA-F]/}"
if [[ -f "$LOG_FILE" ]] && (($(wc -c <"$LOG_FILE") > 5 * 1024 * 1024)); then
    : >"$LOG_FILE"
fi
echo "===== deploy run $(date '+%Y-%m-%d %H:%M:%S') sha=${SHA:0:7} =====" >> "$LOG_FILE"
nohup bash "$DEPLOY_SCRIPT" "$@" >> "$LOG_FILE" 2>&1 &
DEPLOY_PID=$!

echo "[deploy-wrapper] Deploy started (pid=$DEPLOY_PID, log=$LOG_FILE)"
