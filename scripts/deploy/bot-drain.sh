#!/bin/bash
# Bot drain for deploys (#2872): do not recreate the bot while people are
# listening. Sourced by scripts/deploy.sh, which provides log, notify,
# docker_compose, LOCK_DIR and LOCK_PID_FILE.
#
# When the bot needs a recreate and a session has someone listening, the
# deploy rolls out everything else and leaves the running bot alone. A detached
# watcher then polls the bot and recreates it once the rooms are empty. The
# wait is capped: BOT_DRAIN_TIMEOUT_SECONDS after the first deferral the bot is
# recreated anyway, by the watcher or by the next deploy.
#
# Knobs (environment):
#   DEPLOY_FORCE_BOT_RESTART=true  recreate now, without waiting
#   BOT_DRAIN_TIMEOUT_SECONDS      longest wait from the first deferral (4h)
#   BOT_DRAIN_POLL_SECONDS         watcher poll interval (60s)
#   BOT_DRAIN_HEALTH_SECONDS       how long a recreated bot gets to be healthy (180s)
#   BOT_LISTENERS_CMD              test seam: prints the listener count
#   BOT_DRAIN_BOUNDARY_RESTART     false: never signal, only wait (default on)
#   BOT_DRAIN_BOUNDARY_POLL_SECONDS watcher poll once the bot was signaled (5s)
#   BOT_DRAIN_SUPPORTED_CMD        test seam: exits 0 when the bot handles SIGUSR2
#
# Restart between songs (2026-11-29): when it defers, the drain also sends the
# bot SIGUSR2, once. The bot then pauses each session as its next track starts
# and stops counting it as listening (bot restartDrain.ts), so the count drops
# to 0 at song boundaries, within minutes instead of hours, and the new bot
# plays the held song from its start. Only a bot that exposes
# lucky_bot_restart_drain_supported is signaled: Node's default for SIGUSR2 is
# to exit.

BOT_DRAIN_TIMEOUT_SECONDS="${BOT_DRAIN_TIMEOUT_SECONDS:-14400}"
BOT_DRAIN_POLL_SECONDS="${BOT_DRAIN_POLL_SECONDS:-60}"
BOT_DRAIN_HEALTH_SECONDS="${BOT_DRAIN_HEALTH_SECONDS:-180}"
# Under DEPLOY_DIR like the last-good file, so the cap survives a webhook
# container restart. Ignored by git, so the deploy's `git clean` keeps it.
BOT_DEFERRED_SINCE_FILE="${BOT_DEFERRED_SINCE_FILE:-${DEPLOY_DIR:-/repo}/.deploy-bot-deferred-since}"
BOT_DRAIN_PID_FILE="${BOT_DRAIN_PID_FILE:-/tmp/lucky-bot-drain.pid}"
BOT_DRAIN_CONTAINER="${BOT_DRAIN_CONTAINER:-lucky-bot}"
BOT_DRAIN_BOUNDARY_POLL_SECONDS="${BOT_DRAIN_BOUNDARY_POLL_SECONDS:-5}"
BOT_BOUNDARY_SIGNALED_FILE="${BOT_BOUNDARY_SIGNALED_FILE:-${DEPLOY_DIR:-/repo}/.deploy-bot-boundary-signaled}"
# The bot gives up holding 10 min after a request (RELEASE_MS); past that, a
# signal of our own is stale and may be sent again.
BOT_BOUNDARY_RESIGNAL_SECONDS="${BOT_BOUNDARY_RESIGNAL_SECONDS:-660}"

# Prints the bot's lucky_bot_active_listener_sessions gauge. Fails when the
# bot is down, predates the gauge, or reports -1 (queues unreadable).
bot_active_listeners() {
    local out
    if [[ -n "${BOT_LISTENERS_CMD:-}" ]]; then
        out=$($BOT_LISTENERS_CMD 2>/dev/null) || return 1
    else
        # The bot image has node but no curl; read /metrics from inside it.
        out=$(docker exec "$BOT_DRAIN_CONTAINER" node -e '
            const port = process.env.METRICS_PORT || 9091
            fetch(`http://127.0.0.1:${port}/metrics`, { signal: AbortSignal.timeout(5000) })
                .then((r) => r.text())
                .then((t) => {
                    const m = t.match(/^lucky_bot_active_listener_sessions(?:\{[^}]*\})?\s+(-?\d+)/m)
                    if (!m) process.exit(3)
                    console.log(m[1])
                })
                .catch(() => process.exit(2))
        ' 2>/dev/null) || return 1
    fi
    [[ "$out" =~ ^[0-9]+$ ]] || return 1
    printf '%s\n' "$out"
}

# True when the running bot handles SIGUSR2 (exposes the support gauge).
bot_restart_drain_supported() {
    if [[ -n "${BOT_DRAIN_SUPPORTED_CMD:-}" ]]; then
        $BOT_DRAIN_SUPPORTED_CMD >/dev/null 2>&1
        return
    fi
    docker exec "$BOT_DRAIN_CONTAINER" node -e '
        const port = process.env.METRICS_PORT || 9091
        fetch(`http://127.0.0.1:${port}/metrics`, { signal: AbortSignal.timeout(5000) })
            .then((r) => r.text())
            .then((t) => process.exit(/^lucky_bot_restart_drain_supported(?:\{[^}]*\})?\s+1\b/m.test(t) ? 0 : 3))
            .catch(() => process.exit(2))
    ' >/dev/null 2>&1
}

# True while a signal we sent is recent enough that the bot still holds.
bot_boundary_signaled() {
    local at
    at=$(cat "$BOT_BOUNDARY_SIGNALED_FILE" 2>/dev/null || true)
    [[ "$at" =~ ^[0-9]+$ ]] && (( $(date +%s) - at < BOT_BOUNDARY_RESIGNAL_SECONDS ))
}

# Asks the bot, once, to hold each session at its next track. Best effort: any
# failure leaves the plain wait for empty rooms in place.
bot_request_boundary_restart() {
    [[ "${BOT_DRAIN_BOUNDARY_RESTART:-true}" =~ ^(0|false|no)$ ]] && return 0
    bot_boundary_signaled && return 0
    if ! bot_restart_drain_supported; then
        log "Bot drain: running bot predates restart between songs; waiting for empty rooms"
        return 0
    fi
    if docker kill -s USR2 "$BOT_DRAIN_CONTAINER" >/dev/null 2>&1; then
        date +%s >"$BOT_BOUNDARY_SIGNALED_FILE" 2>/dev/null || true
        log "Bot drain: asked the bot to restart between songs (SIGUSR2)"
    else
        log "WARN: could not signal the bot; waiting for empty rooms"
    fi
}

# False only when docker says the bot is stopped; an inspect error is unknown
# and counts as running, so a docker hiccup never cuts a session short.
bot_drain_running() {
    local state
    state=$(docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.State.Running}}' 2>/dev/null) || return 0
    [[ "$state" == "true" ]]
}

# True once the first deferral is BOT_DRAIN_TIMEOUT_SECONDS old.
bot_drain_cap_reached() {
    local since
    since=$(cat "$BOT_DEFERRED_SINCE_FILE" 2>/dev/null || true)
    [[ "$since" =~ ^[0-9]+$ ]] && (( $(date +%s) - since >= BOT_DRAIN_TIMEOUT_SECONDS ))
}

bot_force_restart_requested() {
    [[ "${DEPLOY_FORCE_BOT_RESTART:-}" =~ ^(1|true|yes)$ ]]
}

bot_drain_clear() {
    rm -f "$BOT_DEFERRED_SINCE_FILE" "$BOT_BOUNDARY_SIGNALED_FILE" \
        "$BOT_SWAP_PROTECTED_SINCE_FILE" 2>/dev/null || true
}

# Sets BOT_DRAIN_DECISION to "recreate" or "defer" and logs why.
# Arg 1 "schema_changed": the database schema moved since the running bot's
# commit; the migrations already ran, so an old bot must not keep running on
# the new schema. Arg 1 "watch": called by the watcher, where an unreadable
# count skips one poll (until the cap) instead of cutting off a session.
# BOT_DRAIN_LISTENERS is set to the count read (empty when unknown), so the
# caller can say how many people a forced recreate cut off. Call it directly,
# not in $(...): the results are globals and log writes to stdout.
bot_drain_decide() {
    local mode="${1:-}" now since
    BOT_DRAIN_LISTENERS=""
    # Read by bot_handover_run: a schema change swaps without any wait.
    BOT_DRAIN_SCHEMA_CHANGED=false
    [[ "$mode" == "schema_changed" ]] && BOT_DRAIN_SCHEMA_CHANGED=true
    BOT_DRAIN_DECISION=recreate
    BOT_DRAIN_SWAP=false
    BOT_DRAIN_WAITING="session(s) listening"
    BOT_DRAIN_CAP_MINUTES=$(( BOT_DRAIN_TIMEOUT_SECONDS / 60 ))
    if bot_force_restart_requested; then
        log "Bot drain: DEPLOY_FORCE_BOT_RESTART set; recreating without waiting"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    # A bot that hands over to a standby waits by the swap priority rule
    # instead of for empty rooms. A schema change still swaps right away.
    if [[ "$mode" != "schema_changed" ]] && bot_handover_supported \
        && bot_swap_decide "$mode"; then
        return 0
    fi
    if ! BOT_DRAIN_LISTENERS=$(bot_active_listeners); then
        BOT_DRAIN_LISTENERS=""
        # A stopped bot has nobody to protect; only a running one waits.
        if [[ "$mode" == "watch" ]] && bot_drain_running && ! bot_drain_cap_reached; then
            log "Bot drain: listener count unavailable; checking again next poll"
            BOT_DRAIN_DECISION=defer
            return 0
        fi
        log "Bot drain: listener count unavailable; recreating as before"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    if (( BOT_DRAIN_LISTENERS == 0 )); then
        log "Bot drain: nobody listening; recreating"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    if [[ "$mode" == "schema_changed" ]]; then
        log "Bot drain: ${BOT_DRAIN_LISTENERS} session(s) listening, but the schema changed; recreating"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    now=$(date +%s)
    since=$(cat "$BOT_DEFERRED_SINCE_FILE" 2>/dev/null || true)
    if ! [[ "$since" =~ ^[0-9]+$ ]]; then
        since="$now"
        # Without the record the cap could never fire: recreate instead.
        if ! printf '%s\n' "$since" >"$BOT_DEFERRED_SINCE_FILE" 2>/dev/null; then
            log "WARN: could not record bot deferral start to $BOT_DEFERRED_SINCE_FILE; recreating instead"
            BOT_DRAIN_DECISION=recreate
            return 0
        fi
    fi
    if (( now - since >= BOT_DRAIN_TIMEOUT_SECONDS )); then
        log "Bot drain: ${BOT_DRAIN_LISTENERS} session(s) listening, but deferred for $(( (now - since) / 60 )) min (cap $(( BOT_DRAIN_TIMEOUT_SECONDS / 60 )) min); recreating"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    log "Bot drain: ${BOT_DRAIN_LISTENERS} session(s) listening; deferring the bot recreate"
    BOT_DRAIN_DECISION=defer
    bot_request_boundary_restart
}

# Stops a watcher left by an earlier deploy: the current deploy decides again.
bot_drain_cancel() {
    local pid
    pid=$(cat "$BOT_DRAIN_PID_FILE" 2>/dev/null || true)
    if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then
        kill "$pid" 2>/dev/null || true
        log "Bot drain: stopped the watcher from an earlier deploy (pid $pid)"
    fi
    rm -f "$BOT_DRAIN_PID_FILE" 2>/dev/null || true
}

bot_drain_wait_healthy() {
    local waited=0 health
    while (( waited < BOT_DRAIN_HEALTH_SECONDS )); do
        health=$(docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.State.Health.Status}}' 2>/dev/null || true)
        [[ "$health" == "healthy" ]] && return 0
        sleep 5
        waited=$((waited + 5))
    done
    return 1
}

# Standby handover (2026-12-06). A bot that exposes
# lucky_bot_handover_supported is not recreated in place: a second replica
# boots next to it on the new image as a standby (logged in, player loaded,
# nothing registered), the old one is stopped (SIGTERM: it saves the sessions,
# closes the gateway and releases its Redis lease last), and the standby is
# asked to take over (SIGWINCH) and restores the sessions. Listeners hear a
# voice join instead of a whole boot. The new container is then renamed to
# lucky-bot, the name every check and dashboard uses.
#
# Knobs (environment):
#   BOT_HANDOVER_ENABLED=false       always recreate in place
#   BOT_HANDOVER_READY_SECONDS       how long the standby gets to be healthy and waiting (150s)
#   BOT_HANDOVER_TAKEOVER_SECONDS    how long it gets to take over once asked (40s)
#   BOT_HANDOVER_POLL_SECONDS        poll interval (2s)
#   BOT_GAUGE_CMD                    test seam: "<cmd> <container> <gauge>" prints the value
BOT_HANDOVER_READY_SECONDS="${BOT_HANDOVER_READY_SECONDS:-150}"
BOT_HANDOVER_TAKEOVER_SECONDS="${BOT_HANDOVER_TAKEOVER_SECONDS:-40}"
BOT_HANDOVER_POLL_SECONDS="${BOT_HANDOVER_POLL_SECONDS:-2}"

# Swap priority (2026-12-06, Luk's rule; bot swapPlan.ts). With a bot that
# hands over, the drain no longer waits for empty rooms nor holds sessions
# (SIGUSR2): it reads two gauges of the running bot.
#   lucky_bot_swap_blocking_sessions: external servers in their first
#     session with someone in the call. The swap waits for them to end, up
#     to BOT_SWAP_BLOCKING_WAIT_SECONDS (45 min) from the first deferral.
#   lucky_bot_swap_protected_mid_track_sessions: servers in their 2nd or 3rd
#     session (or back after 30 days) on a requested track, more than a
#     minute from its end. The standby boots first, then the old bot is
#     stopped once none is mid-track, up to BOT_SWAP_PROTECTED_WAIT_SECONDS
#     (30 min).
# Everything else is swapped right away. DEPLOY_FORCE_BOT_RESTART (the
# deploy workflow's force_bot_restart, used for hotfixes) skips both waits.
# A bot that cannot read its sessions (-1) falls back to the listener wait.
#   BOT_SWAP_POLL_SECONDS            watcher poll while waiting by this rule (15s)
#   BOT_SWAP_GATE_POLL_SECONDS       poll while the standby waits for a track end (5s)
BOT_SWAP_BLOCKING_WAIT_SECONDS="${BOT_SWAP_BLOCKING_WAIT_SECONDS:-2700}"
BOT_SWAP_PROTECTED_WAIT_SECONDS="${BOT_SWAP_PROTECTED_WAIT_SECONDS:-1800}"
BOT_SWAP_POLL_SECONDS="${BOT_SWAP_POLL_SECONDS:-15}"
BOT_SWAP_GATE_POLL_SECONDS="${BOT_SWAP_GATE_POLL_SECONDS:-5}"
BOT_SWAP_PROTECTED_SINCE_FILE="${BOT_SWAP_PROTECTED_SINCE_FILE:-${DEPLOY_DIR:-/repo}/.deploy-bot-protected-since}"

# Per-guild handover (2026-12-06). When the old bot exposes
# lucky_bot_guild_handover_supported, a ready standby is not woken by one cut:
# the old bot gets SIGWINCH and, seeing the standby, moves each guild to it at
# that guild's next track boundary (bot guildHandover.ts). The deploy waits
# for lucky_bot_guild_handover_pending to read 0, then stops the old bot and
# wakes the standby as before; the protected-track gate is not needed then.
# An old bot that never enters the migration, or leaves it (pending -1: no
# standby seen, or a handover that reached nobody), is swapped as before,
# protected-track gate included. A long track
# past the cap is cut at the stop and resumes from its position.
# DEPLOY_FORCE_BOT_RESTART (hotfix) and a schema change skip the wait.
#   BOT_GUILD_HANDOVER_ENABLED=false   always stop the old bot at once
#   BOT_GUILD_HANDOVER_WAIT_SECONDS    longest wait for every guild to move (480s)
#   BOT_GUILD_HANDOVER_POLL_SECONDS    poll interval (3s)
#   BOT_GUILD_HANDOVER_ENTER_SECONDS   how long the old bot gets to enter the migration (15s)
BOT_GUILD_HANDOVER_WAIT_SECONDS="${BOT_GUILD_HANDOVER_WAIT_SECONDS:-480}"
BOT_GUILD_HANDOVER_POLL_SECONDS="${BOT_GUILD_HANDOVER_POLL_SECONDS:-3}"
BOT_GUILD_HANDOVER_ENTER_SECONDS="${BOT_GUILD_HANDOVER_ENTER_SECONDS:-15}"

# Prints one gauge of a bot container's /metrics; fails when unreadable.
bot_gauge() {
    local container="$1" gauge="$2" out
    if [[ -n "${BOT_GAUGE_CMD:-}" ]]; then
        out=$($BOT_GAUGE_CMD "$container" "$gauge" 2>/dev/null) || return 1
    else
        out=$(docker exec "$container" node -e '
            const name = process.argv[1]
            const port = process.env.METRICS_PORT || 9091
            fetch(`http://127.0.0.1:${port}/metrics`, { signal: AbortSignal.timeout(5000) })
                .then((r) => r.text())
                .then((t) => {
                    const line = t.split("\n").find((l) => l === name || l.startsWith(name + " ") || l.startsWith(name + "{"))
                    if (!line) process.exit(3)
                    console.log(line.trim().split(/\s+/).pop())
                })
                .catch(() => process.exit(2))
        ' "$gauge" 2>/dev/null) || return 1
    fi
    [[ "$out" =~ ^-?[0-9]+$ ]] || return 1
    printf '%s\n' "$out"
}

# True when the running bot can hand over to a standby.
bot_handover_supported() {
    [[ "${BOT_HANDOVER_ENABLED:-true}" =~ ^(0|false|no)$ ]] && return 1
    [[ "$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_handover_supported)" == "1" ]]
}

# Gives the single running bot replica the canonical name. Compose names a
# recreated bot lucky-bot-N (the service has no container_name, so a standby
# can run next to it); health checks, alerts and dashboards use lucky-bot.
# Leaves things alone while two replicas run (a handover in progress).
bot_settle_name() {
    local ids id name
    ids=$(docker_compose ps -q bot 2>/dev/null) || return 0
    [[ -n "$ids" ]] || return 0
    [[ "$(printf '%s\n' "$ids" | grep -c .)" == "1" ]] || return 0
    id=$(printf '%s\n' "$ids" | head -1)
    name=$(docker inspect "$id" --format '{{.Name}}' 2>/dev/null) || return 0
    name="${name#/}"
    [[ "$name" == "$BOT_DRAIN_CONTAINER" ]] && return 0
    # A stopped container left with the canonical name blocks the rename.
    if docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.State.Running}}' 2>/dev/null | grep -qx false; then
        docker rm "$BOT_DRAIN_CONTAINER" >/dev/null 2>&1 || true
    fi
    if docker rename "$id" "$BOT_DRAIN_CONTAINER" >/dev/null 2>&1; then
        log "Bot container ${name} renamed to ${BOT_DRAIN_CONTAINER}"
    else
        log "WARN: could not rename bot container ${name} to ${BOT_DRAIN_CONTAINER}; checks by name will miss it"
        notify 16753920 "Bot Rename Failed" "The bot runs as ${name}; rename it to ${BOT_DRAIN_CONTAINER} by hand"
    fi
}

# The swap priority half of bot_drain_decide. Returns 1, deciding nothing,
# when the bot cannot read its sessions; the caller then waits for listeners.
bot_swap_decide() {
    local mode="$1" blocking protected now since
    blocking=$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_swap_blocking_sessions) || return 1
    protected=$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_swap_protected_mid_track_sessions) || return 1
    (( blocking >= 0 && protected >= 0 )) || return 1
    BOT_DRAIN_SWAP=true
    if (( blocking == 0 && protected == 0 )); then
        log "Bot drain: no first or protected session mid-track; swapping"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    if (( blocking == 0 )) && [[ "$mode" == "watch" ]]; then
        # The handover boots the standby, then waits for the track end.
        log "Bot drain: ${protected} protected session(s) mid-track; swapping at the end of the track"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    if (( blocking == 0 )); then
        # The deploy itself does not hold for a track: the watcher does.
        BOT_DRAIN_LISTENERS="$protected"
        BOT_DRAIN_WAITING="protected session(s) mid-track"
        BOT_DRAIN_CAP_MINUTES=$(( BOT_SWAP_PROTECTED_WAIT_SECONDS / 60 ))
    else
        BOT_DRAIN_LISTENERS="$blocking"
        BOT_DRAIN_WAITING="first session(s) in a call"
        BOT_DRAIN_CAP_MINUTES=$(( BOT_SWAP_BLOCKING_WAIT_SECONDS / 60 ))
    fi
    now=$(date +%s)
    since=$(cat "$BOT_DEFERRED_SINCE_FILE" 2>/dev/null || true)
    if ! [[ "$since" =~ ^[0-9]+$ ]]; then
        since="$now"
        if ! printf '%s\n' "$since" >"$BOT_DEFERRED_SINCE_FILE" 2>/dev/null; then
            log "WARN: could not record bot deferral start to $BOT_DEFERRED_SINCE_FILE; swapping instead"
            BOT_DRAIN_DECISION=recreate
            return 0
        fi
    fi
    if (( blocking > 0 && now - since >= BOT_SWAP_BLOCKING_WAIT_SECONDS )); then
        log "Bot drain: ${blocking} first session(s) in a call, but waited $(( (now - since) / 60 )) min (cap ${BOT_DRAIN_CAP_MINUTES} min); swapping"
        BOT_DRAIN_DECISION=recreate
        return 0
    fi
    log "Bot drain: ${BOT_DRAIN_LISTENERS} ${BOT_DRAIN_WAITING}; deferring the swap"
    BOT_DRAIN_DECISION=defer
    return 0
}

# A hotfix (DEPLOY_FORCE_BOT_RESTART) or a schema change: swap at once. The
# old bot must not keep running on the new schema.
bot_handover_urgent() {
    bot_force_restart_requested || [[ "${BOT_DRAIN_SCHEMA_CHANGED:-false}" == "true" ]]
}

# True when the running bot hands guilds over one by one on SIGWINCH.
bot_guild_handover_supported() {
    [[ "${BOT_GUILD_HANDOVER_ENABLED:-true}" =~ ^(0|false|no)$ ]] && return 1
    [[ "$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_guild_handover_supported)" == "1" ]]
}

# Asks the old bot (SIGWINCH) to move each guild to the ready standby at its
# next track and waits until none is left. SIGWINCH, not SIGUSR2: without a
# standby the old bot then does nothing, instead of holding every session.
# Returns 0 to go on with the stop (all moved, or the cap), 1 when the
# standby stopped, 3 when the old bot is not migrating (could not be
# signaled, did not start, or left the migration): the caller then takes the
# classic path, protected-track gate included.
bot_guild_handover_wait() {
    local id="$1" n entered=false
    local deadline=$(( SECONDS + BOT_GUILD_HANDOVER_WAIT_SECONDS ))
    local enter_deadline=$(( SECONDS + BOT_GUILD_HANDOVER_ENTER_SECONDS ))
    if ! docker kill -s WINCH "$BOT_DRAIN_CONTAINER" >/dev/null 2>&1; then
        log "Bot handover: could not signal the old bot; swapping as before"
        return 3
    fi
    log "Bot handover: asked the old bot to move each server at its next track (up to $(( BOT_GUILD_HANDOVER_WAIT_SECONDS / 60 )) min)"
    while :; do
        [[ "$(docker inspect "$id" --format '{{.State.Running}}' 2>/dev/null)" == "false" ]] && return 1
        if n=$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_guild_handover_pending); then
            if (( n == 0 )); then
                log "Bot handover: every server moved to the standby"
                return 0
            fi
            if (( n == -1 )); then
                if [[ "$entered" == "true" ]]; then
                    log "Bot handover: the old bot left the per-server handover; swapping as before"
                    return 3
                fi
                if (( SECONDS >= enter_deadline )); then
                    log "Bot handover: the old bot did not start the per-server handover; swapping as before"
                    return 3
                fi
            elif (( n > 0 )); then
                entered=true
            fi
        else
            # A stopped old bot has nothing left to move.
            bot_drain_running || return 0
        fi
        if (( SECONDS >= deadline )); then
            log "Bot handover: ${n:-an unknown number of} server(s) still on the old bot after $(( BOT_GUILD_HANDOVER_WAIT_SECONDS / 60 )) min; stopping it"
            return 0
        fi
        sleep "$BOT_GUILD_HANDOVER_POLL_SECONDS"
    done
}

# Holds a ready standby until no protected session of the old bot is far
# from its track end. Returns 1 when the standby stopped meanwhile. A count
# the old bot cannot give (unreadable, -1) is waited on like a protected
# track, up to the same cap; a stopped old bot has nothing to protect.
bot_handover_wait_protected() {
    local id="$1" n now since
    bot_handover_urgent && return 0
    while :; do
        [[ "$(docker inspect "$id" --format '{{.State.Running}}' 2>/dev/null)" == "false" ]] && return 1
        if ! n=$(bot_gauge "$BOT_DRAIN_CONTAINER" lucky_bot_swap_protected_mid_track_sessions) || (( n < 0 )); then
            bot_drain_running || return 0
            n="an unknown number of"
        elif (( n == 0 )); then
            return 0
        fi
        now=$(date +%s)
        since=$(cat "$BOT_SWAP_PROTECTED_SINCE_FILE" 2>/dev/null || true)
        if ! [[ "$since" =~ ^[0-9]+$ ]]; then
            since="$now"
            printf '%s\n' "$since" >"$BOT_SWAP_PROTECTED_SINCE_FILE" 2>/dev/null || return 0
            log "Bot handover: ${n} protected session(s) mid-track; swapping when the track is about to end (up to $(( BOT_SWAP_PROTECTED_WAIT_SECONDS / 60 )) min)"
        fi
        if (( now - since >= BOT_SWAP_PROTECTED_WAIT_SECONDS )); then
            log "Bot handover: ${n} protected session(s) still mid-track after $(( (now - since) / 60 )) min; swapping"
            return 0
        fi
        sleep "$BOT_SWAP_GATE_POLL_SECONDS"
    done
}

bot_handover_wait_standby() {
    local id="$1" deadline=$(( SECONDS + BOT_HANDOVER_READY_SECONDS )) health
    while (( SECONDS < deadline )); do
        health=$(docker inspect "$id" --format '{{.State.Health.Status}}' 2>/dev/null || true)
        if [[ "$health" == "healthy" && "$(bot_gauge "$id" lucky_bot_standby)" == "1" ]]; then
            return 0
        fi
        [[ "$(docker inspect "$id" --format '{{.State.Running}}' 2>/dev/null)" == "false" ]] && return 1
        sleep "$BOT_HANDOVER_POLL_SECONDS"
    done
    return 1
}

bot_handover_wait_active() {
    local id="$1" deadline=$(( SECONDS + BOT_HANDOVER_TAKEOVER_SECONDS ))
    while (( SECONDS < deadline )); do
        [[ "$(bot_gauge "$id" lucky_bot_standby)" == "0" ]] && return 0
        sleep "$BOT_HANDOVER_POLL_SECONDS"
    done
    return 1
}

# Swaps the running bot for one on IMAGE_TAG through a standby.
# Returns 0 when the new bot took over, 1 when it failed after the old bot
# stopped (the old one was started again), 2 when the old bot was not
# stopped (the caller recreates in place as before; servers a standby that
# died had already taken come back from their snapshots at that boot).
bot_handover() {
    local rc=0
    bot_handover_run || rc=$?
    # The protected wait belongs to this swap only, whatever its outcome.
    rm -f "$BOT_SWAP_PROTECTED_SINCE_FILE" 2>/dev/null || true
    return "$rc"
}

bot_handover_run() {
    local old_id new_id guild_rc per_guild=false gate=true
    old_id=$(docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.Id}}' 2>/dev/null) || return 2
    [[ -n "$old_id" ]] || return 2
    if ! docker_compose up -d --no-deps --no-recreate --scale bot=2 bot; then
        log "Bot handover: could not start a standby; recreating in place"
        return 2
    fi
    new_id=$(docker_compose ps -q bot 2>/dev/null | grep -v "^${old_id}" | head -1)
    if [[ -z "$new_id" ]]; then
        log "Bot handover: no standby replica found; recreating in place"
        return 2
    fi
    log "Bot handover: standby ${new_id:0:12} starting on ${IMAGE_TAG}"
    if ! bot_handover_wait_standby "$new_id"; then
        log "Bot handover: standby not ready after ${BOT_HANDOVER_READY_SECONDS}s; removing it and recreating in place"
        docker rm -f "$new_id" >/dev/null 2>&1 || true
        return 2
    fi
    if bot_handover_urgent; then
        log "Bot handover: hotfix or schema change; swapping without waiting for track ends"
        gate=false
    elif bot_guild_handover_supported; then
        per_guild=true
        guild_rc=0
        bot_guild_handover_wait "$new_id" || guild_rc=$?
        if (( guild_rc == 1 )); then
            # Servers it already took come back through the snapshots the
            # recreated bot restores at boot.
            log "Bot handover: standby stopped while servers moved to it; recreating in place"
            docker rm -f "$new_id" >/dev/null 2>&1 || true
            return 2
        fi
        # 0: every server moved (or the cap): no track left to protect.
        (( guild_rc == 0 )) && gate=false
    fi
    if [[ "$gate" == "true" ]] && ! bot_handover_wait_protected "$new_id"; then
        log "Bot handover: standby stopped while waiting for a track end; recreating in place"
        docker rm -f "$new_id" >/dev/null 2>&1 || true
        return 2
    fi
    log "Bot handover: standby ready; stopping the old bot"
    docker stop -t 30 "$old_id" >/dev/null 2>&1 || true
    if [[ "$(docker inspect "$old_id" --format '{{.State.Running}}' 2>/dev/null)" != "false" ]]; then
        # Waking the standby now would make two active bots.
        log "Bot handover ERROR: the old bot did not stop; removing the standby"
        docker rm -f "$new_id" >/dev/null 2>&1 || true
        if [[ "$per_guild" == "true" ]]; then
            # The old bot left alone the servers it handed to the removed
            # standby. A restart makes it restore every saved session,
            # those included.
            if docker restart -t 30 "$old_id" >/dev/null 2>&1; then
                log "Bot handover: restarted the old bot so it takes the moved servers back"
            else
                log "Bot handover ERROR: could not restart the old bot; the moved servers stay silent until the next restart"
            fi
        fi
        notify 16711680 "Bot Handover Failed" "The old bot did not stop; the standby on ${IMAGE_TAG} was removed"
        return 1
    fi
    docker kill -s WINCH "$new_id" >/dev/null 2>&1 || true
    if bot_handover_wait_active "$new_id"; then
        docker rm "$old_id" >/dev/null 2>&1 || true
        bot_settle_name
        log "Bot handover: new bot on ${IMAGE_TAG} took over"
        return 0
    fi
    log "Bot handover ERROR: standby did not take over in ${BOT_HANDOVER_TAKEOVER_SECONDS}s; starting the old bot again"
    docker rm -f "$new_id" >/dev/null 2>&1 || true
    if docker start "$old_id" >/dev/null 2>&1; then
        notify 16711680 "Bot Handover Failed" "The new bot on ${IMAGE_TAG} did not take over; the previous bot was started again"
    else
        notify 16711680 "Bot Handover Failed" "The new bot on ${IMAGE_TAG} did not take over and the previous bot could not be started"
    fi
    return 1
}

# Recreates the bot from the current IMAGE_TAG under the deploy lock. If the
# new bot never turns healthy, puts the previous image back by its image ID
# (re-tagged), since the tag may now point at the new image (e.g. latest).
# Returns 2 when compose could not even start the recreate (nothing changed).
bot_drain_recreate() {
    local previous_id previous_ref rollback_tag="drain-rollback" handover_rc
    if bot_handover_supported; then
        handover_rc=0
        bot_handover || handover_rc=$?
        # 0: swapped; 1: failed, old bot running again (the next deploy or
        # watcher poll retries). 2: nothing changed, recreate in place.
        [[ $handover_rc -ne 2 ]] && return "$handover_rc"
    fi
    previous_id=$(docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.Image}}' 2>/dev/null || true)
    previous_ref=$(docker inspect "$BOT_DRAIN_CONTAINER" --format '{{.Config.Image}}' 2>/dev/null || true)
    if ! docker_compose up -d --no-deps bot; then
        # The watcher retries this every poll, so it notifies only when it
        # gives up.
        log "Bot drain ERROR: docker compose up for the bot failed"
        return 2
    fi
    bot_settle_name
    if bot_drain_wait_healthy; then
        log "Bot drain: bot recreated on ${IMAGE_TAG} and healthy"
        return 0
    fi
    log "Bot drain ERROR: bot on ${IMAGE_TAG} not healthy after ${BOT_DRAIN_HEALTH_SECONDS}s"
    if [[ -n "$previous_id" && "$previous_ref" == *:* ]] \
        && docker tag "$previous_id" "${previous_ref%:*}:${rollback_tag}" \
        && IMAGE_TAG="$rollback_tag" docker_compose up -d --no-deps bot \
        && bot_settle_name; then
        log "Bot drain: put the bot back on its previous image ${previous_id}"
        notify 16711680 "Bot Restart Failed" "Bot on ${IMAGE_TAG} was unhealthy; back on the previous image"
    else
        notify 16711680 "Bot Restart Failed" "Bot on ${IMAGE_TAG} is unhealthy and the previous image could not be restored"
    fi
    return 1
}

# Watcher body. deploy.sh runs it detached once a deploy that deferred the bot
# has finished. It exits when a newer deploy replaces it (pid file changes) or
# recreates the bot itself (deferral file gone).
bot_drain_watch() {
    trap - EXIT
    set +e
    local me="${BASHPID:-$$}"
    printf '%s\n' "$me" >"$BOT_DRAIN_PID_FILE"
    log "Bot drain watcher started (pid $me, poll ${BOT_DRAIN_POLL_SECONDS}s)"
    while :; do
        # Once the bot holds sessions at song boundaries, the count can reach
        # 0 any second: poll fast so a held room is not left silent.
        if [[ "${BOT_DRAIN_SWAP:-false}" == "true" ]]; then
            sleep "$BOT_SWAP_POLL_SECONDS"
        elif bot_boundary_signaled; then
            sleep "$BOT_DRAIN_BOUNDARY_POLL_SECONDS"
        else
            sleep "$BOT_DRAIN_POLL_SECONDS"
        fi
        [[ "$(cat "$BOT_DRAIN_PID_FILE" 2>/dev/null)" == "$me" ]] || return 0
        if [[ ! -f "$BOT_DEFERRED_SINCE_FILE" ]]; then
            log "Bot drain watcher: deferral cleared elsewhere; exiting"
            rm -f "$BOT_DRAIN_PID_FILE"
            return 0
        fi
        # A deploy in progress decides for itself and stops this watcher.
        [[ -d "$LOCK_DIR" ]] && continue
        bot_drain_decide watch
        [[ "$BOT_DRAIN_DECISION" == "recreate" ]] || continue
        mkdir "$LOCK_DIR" 2>/dev/null || continue
        printf '%s\n' "$me" >"$LOCK_PID_FILE"
        if [[ -n "$BOT_DRAIN_LISTENERS" && "$BOT_DRAIN_LISTENERS" != "0" ]]; then
            notify 16753920 "Bot Restart" "Restarting the bot with ${BOT_DRAIN_LISTENERS} ${BOT_DRAIN_WAITING}: waited the full ${BOT_DRAIN_CAP_MINUTES} min"
        fi
        bot_drain_recreate
        if [[ $? -eq 2 ]]; then
            rm -rf "$LOCK_DIR" 2>/dev/null || true
            # Compose failed before touching the bot: keep the deferral and
            # try again next poll, until the cap.
            bot_drain_cap_reached || continue
            notify 16711680 "Bot Restart Failed" "Deferred bot recreate kept failing until the cap; the bot was not replaced and the next deploy retries"
        fi
        bot_drain_clear
        rm -rf "$LOCK_DIR" 2>/dev/null || true
        rm -f "$BOT_DRAIN_PID_FILE"
        return 0
    done
}
