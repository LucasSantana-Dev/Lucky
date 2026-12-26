import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'

const script = fileURLToPath(new URL('./deploy/bot-drain.sh', import.meta.url))
const toPosix = (p) => p.split(String.fromCharCode(92)).join('/')

// Runs `body` with bot-drain.sh sourced, log/notify/docker_compose stubbed and
// the listener count read from $dir/listeners (one line consumed per read, the
// last one repeating). Returns stdout lines plus the temp dir for inspection.
function run(body, { listeners = ['0'], env = {}, since } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'lucky-bot-drain-'))
    const d = toPosix(dir)
    writeFileSync(join(dir, 'listeners'), listeners.join('\n') + '\n')
    if (since !== undefined) writeFileSync(join(dir, 'since'), `${since}\n`)
    writeFileSync(
        join(dir, 'count.sh'),
        `#!/bin/bash\nf="${d}/listeners"\nline=$(head -1 "$f")\n[ "$(wc -l <"$f")" -gt 1 ] && { tail -n +2 "$f" > "$f.next" && mv "$f.next" "$f"; }\n[ "$line" = fail ] && exit 1\necho "$line"\n`,
    )
    const prelude = [
        'log() { echo "LOG $*"; }',
        'notify() { echo "NOTIFY $2: $3"; }',
        'docker_compose() { echo "COMPOSE $*"; }',
        'docker() { case "$1 $*" in *Health*) echo "${FAKE_HEALTH:-healthy}";; *State.Running*) [ "${FAKE_RUNNING:-true}" = error ] && return 1; echo "${FAKE_RUNNING:-true}";; *Config.Image*) echo ghcr.io/x/lucky-bot:latest;; *"{{.Image}}"*) echo sha256:old;; tag*) echo "TAG ${*:2}";; *) return 1;; esac; }',
        `source "${toPosix(script)}"`,
    ].join('\n')
    const r = spawnSync('bash', ['-c', `${prelude}\n${body}`], {
        encoding: 'utf8',
        // A broken fixture must fail rather than spin the watcher forever.
        timeout: 30_000,
        env: {
            ...process.env,
            BOT_LISTENERS_CMD: `bash ${d}/count.sh`,
            BOT_DEFERRED_SINCE_FILE: `${d}/since`,
            BOT_DRAIN_PID_FILE: `${d}/pid`,
            LOCK_DIR: `${d}/lock`,
            LOCK_PID_FILE: `${d}/lock/pid`,
            BOT_DRAIN_POLL_SECONDS: '0',
            BOT_SWAP_PROTECTED_SINCE_FILE: `${d}/protected-since`,
            IMAGE_TAG: 'new1234',
            ...env,
        },
    })
    if (r.error) {
        rmSync(dir, { recursive: true, force: true })
        throw r.error
    }
    return { status: r.status, out: r.stdout, err: r.stderr, dir }
}

const decide = (opts, arg = '') =>
    run(
        `bot_drain_decide ${arg}; echo "DECISION $BOT_DRAIN_DECISION $BOT_DRAIN_LISTENERS"`,
        opts,
    )

test('recreates when nobody is listening', () => {
    const r = decide({ listeners: ['0'] })
    try {
        assert.match(r.out, /DECISION recreate 0/)
        assert.equal(existsSync(join(r.dir, 'since')), false)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('defers while someone listens and records when the wait started', () => {
    const r = decide({ listeners: ['2'] })
    try {
        assert.match(r.out, /DECISION defer 2/)
        assert.match(readFileSync(join(r.dir, 'since'), 'utf8'), /^\d+\n$/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('keeps the first deferral time across deploys', () => {
    const since = Math.floor(Date.now() / 1000) - 60
    const r = decide({ listeners: ['1'], since })
    try {
        assert.match(r.out, /DECISION defer 1/)
        assert.equal(
            readFileSync(join(r.dir, 'since'), 'utf8').trim(),
            String(since),
        )
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('recreates once the wait passes the timeout', () => {
    const since = Math.floor(Date.now() / 1000) - 7200
    const r = decide({
        listeners: ['1'],
        since,
        env: { BOT_DRAIN_TIMEOUT_SECONDS: '3600' },
    })
    try {
        assert.match(r.out, /DECISION recreate 1/)
        assert.match(r.out, /deferred for 120 min/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('DEPLOY_FORCE_BOT_RESTART skips the wait', () => {
    const r = decide({
        listeners: ['3'],
        env: { DEPLOY_FORCE_BOT_RESTART: 'true' },
    })
    try {
        assert.match(r.out, /DECISION recreate/)
        assert.match(r.out, /DEPLOY_FORCE_BOT_RESTART/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('a schema change does not wait for listeners', () => {
    const r = decide({ listeners: ['2'] }, 'schema_changed')
    try {
        assert.match(r.out, /DECISION recreate 2/)
        assert.match(r.out, /schema changed/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('an unreadable or negative count recreates as before', () => {
    for (const value of ['fail', '-1', 'garbage']) {
        const r = decide({ listeners: [value] })
        try {
            assert.match(r.out, /DECISION recreate \n/, value)
            assert.match(r.out, /listener count unavailable/, value)
        } finally {
            rmSync(r.dir, { recursive: true, force: true })
        }
    }
})

test('the watcher waits for the room to empty, then recreates under the lock', () => {
    const r = run(
        'date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch; echo "EXIT $?"',
        { listeners: ['2', '1', '0'] },
    )
    try {
        assert.equal(r.status, 0, r.err)
        const recreated = r.out.indexOf('COMPOSE up -d --no-deps bot')
        assert.ok(recreated > 0, r.out)
        assert.equal(r.out.match(/deferring/g)?.length, 2)
        assert.match(r.out, /EXIT 0/)
        assert.equal(existsSync(join(r.dir, 'since')), false)
        assert.equal(existsSync(join(r.dir, 'lock')), false)
        assert.equal(existsSync(join(r.dir, 'pid')), false)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher exits without touching the bot when a deploy cleared the deferral', () => {
    const r = run(
        'rm -f "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch; echo "EXIT $?"',
        { listeners: ['0'] },
    )
    try {
        assert.doesNotMatch(r.out, /COMPOSE/)
        assert.match(r.out, /deferral cleared elsewhere/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher puts the previous image back by ID when the new bot is unhealthy', () => {
    const r = run('date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch', {
        listeners: ['0'],
        env: { FAKE_HEALTH: 'unhealthy', BOT_DRAIN_HEALTH_SECONDS: '0' },
    })
    try {
        assert.match(r.out, /not healthy/)
        assert.match(
            r.out,
            /TAG sha256:old ghcr\.io\/x\/lucky-bot:drain-rollback/,
        )
        assert.equal(r.out.match(/COMPOSE up -d --no-deps bot/g)?.length, 2)
        assert.match(r.out, /put the bot back on its previous image sha256:old/)
        assert.match(r.out, /NOTIFY Bot Restart Failed/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher skips a poll when the count is unreadable, then recreates', () => {
    const r = run('date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch', {
        listeners: ['fail', '0'],
    })
    try {
        assert.match(r.out, /checking again next poll/)
        assert.equal(r.out.match(/COMPOSE up -d --no-deps bot/g)?.length, 1)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher recreates a stopped bot without waiting for a count', () => {
    const r = run('date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch', {
        listeners: ['fail'],
        env: { FAKE_RUNNING: 'false' },
    })
    try {
        assert.doesNotMatch(r.out, /checking again next poll/)
        assert.equal(r.out.match(/COMPOSE up -d --no-deps bot/g)?.length, 1)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher keeps waiting when docker cannot say whether the bot runs', () => {
    const r = run('date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch', {
        listeners: ['fail', '0'],
        env: { FAKE_RUNNING: 'error' },
    })
    try {
        assert.match(r.out, /checking again next poll/)
        assert.equal(r.out.match(/COMPOSE up -d --no-deps bot/g)?.length, 1)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the watcher retries when compose fails before touching the bot', () => {
    const r = run(
        'n=0; docker_compose() { n=$((n+1)); echo "COMPOSE $*"; [ $n -gt 1 ]; }; date +%s > "$BOT_DEFERRED_SINCE_FILE"; bot_drain_watch',
        { listeners: ['0'] },
    )
    try {
        assert.equal(r.out.match(/COMPOSE up -d --no-deps bot/g)?.length, 2)
        assert.match(r.out, /recreated on new1234 and healthy/)
        assert.equal(existsSync(join(r.dir, 'since')), false)
        assert.doesNotMatch(r.out, /NOTIFY/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('recreates instead of deferring when the deferral start cannot be recorded', () => {
    const r = decide({
        listeners: ['2'],
        env: { BOT_DEFERRED_SINCE_FILE: '/nonexistent/dir/since' },
    })
    try {
        assert.match(r.out, /DECISION recreate 2/)
        assert.match(r.out, /recreating instead/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

// Restart between songs: the deferral also signals the bot once.
// docker's output is discarded by the script, so kills are logged to a file
// and printed at the end of the body.
const killStub =
    'docker() { [ "$1" = kill ] && { echo "KILL ${*:2}" >>"$BOT_DRAIN_PID_FILE.kills"; return 0; }; return 1; }'
const boundary = (
    body,
    { supported = true, env = {}, listeners = ['2'] } = {},
) =>
    run(
        `${killStub}\n${body}\ncat "$BOT_DRAIN_PID_FILE.kills" 2>/dev/null; true`,
        {
            listeners,
            env: {
                BOT_DRAIN_SUPPORTED_CMD: supported ? 'true' : 'false',
                ...env,
            },
        },
    )

test('a deferral asks a bot that supports it to restart between songs, once', () => {
    const r = boundary(
        'BOT_BOUNDARY_SIGNALED_FILE="$BOT_DRAIN_PID_FILE.sig"; bot_drain_decide; bot_drain_decide; echo "DECISION $BOT_DRAIN_DECISION"; [ -f "$BOT_BOUNDARY_SIGNALED_FILE" ] && echo SIGNALED',
    )
    assert.equal(r.status, 0, r.err)
    assert.equal(r.out.match(/KILL -s USR2 lucky-bot/g)?.length, 1)
    assert.match(r.out, /asked the bot to restart between songs/)
    assert.match(r.out, /DECISION defer/)
    assert.match(r.out, /SIGNALED/)
})

test('a bot without the handler is never signaled', () => {
    const r = boundary(
        'bot_drain_decide; echo "DECISION $BOT_DRAIN_DECISION"',
        {
            supported: false,
        },
    )
    assert.equal(r.status, 0, r.err)
    assert.doesNotMatch(r.out, /KILL/)
    assert.match(r.out, /predates restart between songs/)
    assert.match(r.out, /DECISION defer/)
})

test('BOT_DRAIN_BOUNDARY_RESTART=false keeps the plain wait', () => {
    const r = boundary('bot_drain_decide', {
        env: { BOT_DRAIN_BOUNDARY_RESTART: 'false' },
    })
    assert.equal(r.status, 0, r.err)
    assert.doesNotMatch(r.out, /KILL/)
})

test('a signal older than the bot hold is sent again', () => {
    const r = boundary(
        'BOT_BOUNDARY_SIGNALED_FILE="$BOT_DRAIN_PID_FILE.sig"; echo $(( $(date +%s) - 700 )) >"$BOT_BOUNDARY_SIGNALED_FILE"; bot_drain_decide',
    )
    assert.equal(r.status, 0, r.err)
    assert.match(r.out, /KILL -s USR2 lucky-bot/)
})

test('nobody listening recreates without signaling, and clear drops the signal mark', () => {
    const r = boundary(
        'BOT_BOUNDARY_SIGNALED_FILE="$BOT_DRAIN_PID_FILE.sig"; date +%s >"$BOT_BOUNDARY_SIGNALED_FILE"; bot_drain_decide; echo "DECISION $BOT_DRAIN_DECISION"; bot_drain_clear; [ -f "$BOT_BOUNDARY_SIGNALED_FILE" ] || echo CLEARED',
        { listeners: ['0'] },
    )
    assert.equal(r.status, 0, r.err)
    assert.doesNotMatch(r.out, /KILL/)
    assert.match(r.out, /DECISION recreate/)
    assert.match(r.out, /CLEARED/)
})

// Standby handover: a stateful fake docker. The old bot is "old1", the
// standby compose starts is "new1". $D/standby holds the standby gauge
// values, one line per read, the last one repeating.
function handover(
    body,
    {
        standby = ['1', '0'],
        health = 'healthy',
        supported = '1',
        blocking,
        protectedMid = ['0'],
        guildSupported,
        pending,
        listeners,
        env = {},
    } = {},
) {
    const lines = (name, values) =>
        values
            ? `printf '%s\\n' ${values.map((v) => `'${v}'`).join(' ')} >"$D/${name}"`
            : ':'
    const prelude = [
        'D="$(dirname "$BOT_DRAIN_PID_FILE")"',
        lines('standby', standby),
        lines('lucky_bot_swap_blocking_sessions', blocking),
        lines('lucky_bot_swap_protected_mid_track_sessions', protectedMid),
        lines(
            'lucky_bot_guild_handover_supported',
            guildSupported && [guildSupported],
        ),
        lines('lucky_bot_guild_handover_pending', pending),
        'echo old1 >"$D/ids"',
        `gauge() { case "$2" in lucky_bot_handover_supported) echo ${supported};; lucky_bot_standby|lucky_bot_swap_*|lucky_bot_guild_handover_*) f="$D/$2"; [ "$2" = lucky_bot_standby ] && f="$D/standby"; [ -f "$f" ] || return 1; line=$(head -1 "$f"); [ "$(wc -l <"$f")" -gt 1 ] && { tail -n +2 "$f" > "$f.next" && mv "$f.next" "$f"; }; echo "$line";; *) return 1;; esac; }`,
        'docker_compose() { echo "COMPOSE $*" >>"$D/calls"; case "$*" in *"--scale bot=2"*) echo new1 >>"$D/ids";; "ps -q bot") cat "$D/ids";; esac; }',
        `docker() { echo "DOCKER $*" >>"$D/calls"; case "$*" in "inspect lucky-bot --format {{.Id}}") echo old1;; *"{{.Name}}"*) [ "$2" = new1 ] && echo /lucky-bot-2 || echo /lucky-bot;; *Health*) echo ${health};; "inspect old1 --format {{.State.Running}}") [ -f "$D/stopped" ] && echo false || echo true;; "inspect new1 --format {{.State.Running}}") [ -f "$D/new-dies" ] && echo false || echo true;; *State.Running*) echo true;; "stop -t 30 old1") [ -n "$FAKE_STOP_FAILS" ] || touch "$D/stopped";; "start old1") rm -f "$D/stopped";; rm*) sed "/^\${*: -1}$/d" "$D/ids" > "$D/ids.next" && mv "$D/ids.next" "$D/ids";; *) return 0;; esac; }`,
    ].join('\n')
    return run(`${prelude}\n${body}\ncat "$D/calls" 2>/dev/null || true`, {
        listeners,
        env: {
            BOT_GAUGE_CMD: 'gauge',
            BOT_HANDOVER_POLL_SECONDS: '0.2',
            BOT_HANDOVER_READY_SECONDS: '2',
            BOT_HANDOVER_TAKEOVER_SECONDS: '2',
            ...env,
        },
    })
}

test('a handover starts a standby, stops the old bot, asks the standby to take over and renames it', () => {
    // BOT_GAUGE_CMD runs as a command, so export the function to it.
    const r = handover('export -f gauge; export D; bot_handover; echo "RC $?"')
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(
            r.out,
            /COMPOSE up -d --no-deps --no-recreate --scale bot=2 bot/,
        )
        const stop = r.out.indexOf('DOCKER stop -t 30 old1')
        const wake = r.out.indexOf('DOCKER kill -s WINCH new1')
        assert.ok(
            stop > 0 && wake > stop,
            'stops the old bot before waking the standby',
        )
        assert.match(r.out, /DOCKER rm old1/)
        assert.match(r.out, /DOCKER rename new1 lucky-bot/)
        assert.match(r.out, /RC 0/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('a standby that never gets ready is removed and the old bot is left alone', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            health: 'starting',
        },
    )
    try {
        assert.match(r.out, /DOCKER rm -f new1/)
        assert.doesNotMatch(r.out, /DOCKER stop/)
        assert.match(r.out, /RC 2/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('a standby that does not take over is removed and the old bot started again', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            standby: ['1'],
        },
    )
    try {
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /DOCKER rm -f new1/)
        assert.match(r.out, /DOCKER start old1/)
        assert.match(r.out, /NOTIFY Bot Handover Failed/)
        assert.match(r.out, /RC 1/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('the drain recreate hands over instead of recreating in place when the bot supports it', () => {
    const r = handover(
        'export -f gauge; export D; bot_drain_recreate; echo "RC $?"',
    )
    try {
        assert.match(r.out, /--scale bot=2/)
        assert.doesNotMatch(r.out, /COMPOSE up -d --no-deps bot\n/)
        assert.match(r.out, /RC 0/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('a bot without handover support is recreated in place and renamed to lucky-bot', () => {
    const r = handover(
        'export -f gauge; export D; echo new1 >"$D/ids"; bot_drain_recreate; echo "RC $?"',
        { supported: '0' },
    )
    try {
        assert.doesNotMatch(r.out, /--scale bot=2/)
        assert.match(r.out, /COMPOSE up -d --no-deps bot/)
        assert.match(r.out, /DOCKER rename new1 lucky-bot/)
        assert.match(r.out, /RC 0/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('BOT_HANDOVER_ENABLED=false keeps the in-place recreate', () => {
    const r = handover(
        'export -f gauge; export D; echo new1 >"$D/ids"; bot_handover_supported && echo YES || echo NO; bot_drain_recreate; echo "RC $?"',
        { env: { BOT_HANDOVER_ENABLED: 'false' } },
    )
    try {
        assert.match(r.out, /NO/)
        assert.doesNotMatch(r.out, /--scale bot=2/)
        assert.match(r.out, /COMPOSE up -d --no-deps bot/)
        assert.match(r.out, /RC 0/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('an old bot that does not stop is left running and the standby removed, never woken', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            env: { FAKE_STOP_FAILS: '1' },
        },
    )
    try {
        assert.match(r.out, /the old bot did not stop/)
        assert.doesNotMatch(r.out, /DOCKER kill -s WINCH/)
        assert.match(r.out, /DOCKER rm -f new1/)
        assert.match(r.out, /RC 1/)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

// Swap priority: with a bot that hands over, the drain waits by the rule in
// swapPlan.ts (first sessions, protected tracks) instead of for empty rooms.
const swapDecide = (opts, arg = '') =>
    handover(
        `export -f gauge; export D; bot_drain_decide ${arg}; echo "DECISION $BOT_DRAIN_DECISION $BOT_DRAIN_LISTENERS $BOT_DRAIN_SWAP"`,
        opts,
    )
const cleanup = (r) => rmSync(r.dir, { recursive: true, force: true })

test('a first session in a call defers the swap without holding anyone', () => {
    const r = swapDecide({
        blocking: ['1'],
        protectedMid: ['0'],
        listeners: ['3'],
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /DECISION defer 1 true/)
        assert.match(r.out, /first session\(s\) in a call; deferring the swap/)
        assert.doesNotMatch(r.out, /USR2/)
        assert.ok(existsSync(join(r.dir, 'since')))
    } finally {
        cleanup(r)
    }
})

test('only cuttable sessions swap right away, whoever is listening', () => {
    const r = swapDecide({
        blocking: ['0'],
        protectedMid: ['0'],
        listeners: ['3'],
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /DECISION recreate {2}true/)
    } finally {
        cleanup(r)
    }
})

test('a protected track defers the deploy to the watcher, which then swaps', () => {
    const deploy = swapDecide({ blocking: ['0'], protectedMid: ['2'] })
    try {
        assert.equal(deploy.status, 0, deploy.err)
        assert.match(deploy.out, /DECISION defer 2 true/)
    } finally {
        cleanup(deploy)
    }
    const watch = swapDecide({ blocking: ['0'], protectedMid: ['2'] }, 'watch')
    try {
        assert.equal(watch.status, 0, watch.err)
        assert.match(watch.out, /DECISION recreate {2}true/)
    } finally {
        cleanup(watch)
    }
})

test('a first session past 45 min is swapped anyway', () => {
    const r = handover(
        'export -f gauge; export D; echo $(( $(date +%s) - 2700 )) >"$D/since"; bot_drain_decide watch; echo "DECISION $BOT_DRAIN_DECISION $BOT_DRAIN_LISTENERS"',
        { blocking: ['2'], protectedMid: ['0'] },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /waited 45 min \(cap 45 min\); swapping/)
        assert.match(r.out, /DECISION recreate 2/)
    } finally {
        cleanup(r)
    }
})

test('a bot that cannot read its sessions falls back to the listener wait', () => {
    const r = swapDecide({
        blocking: ['-1'],
        protectedMid: ['-1'],
        listeners: ['2'],
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /DECISION defer 2 false/)
    } finally {
        cleanup(r)
    }
})

test('a hotfix (forced restart) skips the swap waits', () => {
    const r = swapDecide({
        blocking: ['1'],
        protectedMid: ['1'],
        env: { DEPLOY_FORCE_BOT_RESTART: 'true' },
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /DECISION recreate /)
    } finally {
        cleanup(r)
    }
})

test('a ready standby waits for the protected track to near its end before the old bot stops', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            protectedMid: ['2', '1', '0'],
            env: { BOT_SWAP_GATE_POLL_SECONDS: '0.1' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        const wait = r.out.indexOf(
            '2 protected session(s) mid-track; swapping when the track is about to end',
        )
        const stop = r.out.indexOf('DOCKER stop -t 30 old1')
        assert.ok(wait >= 0, r.out)
        assert.ok(stop > wait, r.out)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('the protected wait gives up after its cap', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            protectedMid: ['1'],
            env: { BOT_SWAP_PROTECTED_WAIT_SECONDS: '0' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /still mid-track after 0 min; swapping/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('an unreadable protected count is waited on like a protected track, and the wait mark is cleared after', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"; [ -f "$BOT_SWAP_PROTECTED_SINCE_FILE" ] && echo MARK_LEFT || echo MARK_CLEARED',
        {
            protectedMid: ['-1'],
            env: { BOT_SWAP_PROTECTED_WAIT_SECONDS: '0' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(
            r.out,
            /an unknown number of protected session\(s\) still mid-track/,
        )
        assert.match(r.out, /RC 0/)
        assert.match(r.out, /MARK_CLEARED/)
    } finally {
        cleanup(r)
    }
})

// Per-guild handover: the old bot moves each server to the ready standby at
// its next track (bot guildHandover.ts); the deploy waits for the pending
// gauge before it stops the old bot.
const guildHandover = (opts = {}) =>
    handover('export -f gauge; export D; bot_handover; echo "RC $?"', {
        guildSupported: '1',
        ...opts,
        env: {
            BOT_GUILD_HANDOVER_POLL_SECONDS: '0.1',
            ...(opts.env ?? {}),
        },
    })

test('a bot that supports it moves each server at its track, then is stopped and the standby woken', () => {
    const r = guildHandover({
        pending: ['-1', '3', '1', '0'],
        protectedMid: ['2'],
    })
    try {
        assert.equal(r.status, 0, r.err)
        const usr2 = r.out.indexOf('DOCKER kill -s WINCH lucky-bot')
        const moved = r.out.indexOf('every server moved to the standby')
        const stop = r.out.indexOf('DOCKER stop -t 30 old1')
        const wake = r.out.indexOf('DOCKER kill -s WINCH new1')
        assert.ok(usr2 >= 0, r.out)
        assert.ok(moved >= 0, r.out)
        assert.ok(stop > usr2, r.out)
        assert.ok(wake > stop, r.out)
        // The protected-track gate is not used in this mode.
        assert.doesNotMatch(r.out, /protected session/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('servers still on the old bot at the cap are cut at the stop', () => {
    const r = guildHandover({
        pending: ['2'],
        env: { BOT_GUILD_HANDOVER_WAIT_SECONDS: '0' },
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(
            r.out,
            /2 server\(s\) still on the old bot after 0 min; stopping it/,
        )
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /DOCKER kill -s WINCH new1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('an old bot that never enters the per-server mode takes the classic path, protected gate included', () => {
    const r = guildHandover({
        pending: ['-1'],
        protectedMid: ['1', '0'],
        env: {
            BOT_GUILD_HANDOVER_ENTER_SECONDS: '0',
            BOT_SWAP_GATE_POLL_SECONDS: '0.1',
        },
    })
    try {
        assert.equal(r.status, 0, r.err)
        const gaveUp = r.out.indexOf(
            'did not start the per-server handover; swapping as before',
        )
        const gate = r.out.indexOf('protected session(s) mid-track')
        const stop = r.out.indexOf('DOCKER stop -t 30 old1')
        assert.ok(gaveUp >= 0, r.out)
        assert.ok(gate > gaveUp, r.out)
        assert.ok(stop > gate, r.out)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('an old bot that leaves the per-server mode midway takes the classic path, protected gate included', () => {
    const r = guildHandover({
        pending: ['2', '-1'],
        protectedMid: ['1', '0'],
        env: { BOT_SWAP_GATE_POLL_SECONDS: '0.1' },
    })
    try {
        assert.equal(r.status, 0, r.err)
        const left = r.out.indexOf(
            'left the per-server handover; swapping as before',
        )
        const gate = r.out.indexOf('protected session(s) mid-track')
        assert.ok(left >= 0, r.out)
        assert.ok(gate > left, r.out)
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('an old bot that does not stop after servers moved is restarted to take them back', () => {
    const r = guildHandover({
        pending: ['0'],
        env: { FAKE_STOP_FAILS: '1' },
    })
    try {
        assert.equal(r.status, 0, r.err)
        const removed = r.out.indexOf('DOCKER rm -f new1')
        const restarted = r.out.indexOf('DOCKER restart -t 30 old1')
        assert.ok(removed >= 0, r.out)
        assert.ok(restarted > removed, r.out)
        assert.doesNotMatch(r.out, /DOCKER kill -s WINCH new1/)
        assert.match(r.out, /RC 1/)
    } finally {
        cleanup(r)
    }
})

test('an old bot that does not stop without the per-server mode is not restarted', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            env: { FAKE_STOP_FAILS: '1' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.doesNotMatch(r.out, /DOCKER restart/)
        assert.match(r.out, /RC 1/)
    } finally {
        cleanup(r)
    }
})

test('an old bot without per-server support gets no SIGWINCH and keeps the protected gate', () => {
    const r = handover(
        'export -f gauge; export D; bot_handover; echo "RC $?"',
        {
            protectedMid: ['1', '0'],
            env: { BOT_SWAP_GATE_POLL_SECONDS: '0.1' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.doesNotMatch(r.out, /kill -s WINCH lucky-bot/)
        assert.match(r.out, /protected session\(s\) mid-track/)
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('BOT_GUILD_HANDOVER_ENABLED=false keeps the protected gate', () => {
    const r = guildHandover({
        pending: ['3'],
        protectedMid: ['1', '0'],
        env: {
            BOT_GUILD_HANDOVER_ENABLED: 'false',
            BOT_SWAP_GATE_POLL_SECONDS: '0.1',
        },
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.doesNotMatch(r.out, /kill -s WINCH lucky-bot/)
        assert.match(r.out, /protected session\(s\) mid-track/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('a hotfix (forced restart) skips the per-server wait', () => {
    const r = guildHandover({
        pending: ['3'],
        // Short caps, so a regression fails on the assertions, not a hang.
        env: {
            DEPLOY_FORCE_BOT_RESTART: 'true',
            BOT_GUILD_HANDOVER_WAIT_SECONDS: '1',
        },
    })
    try {
        assert.equal(r.status, 0, r.err)
        assert.doesNotMatch(r.out, /kill -s WINCH lucky-bot/)
        assert.match(r.out, /hotfix or schema change; swapping without waiting/)
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('a schema change swaps without the per-server or protected waits', () => {
    const r = handover(
        'export -f gauge; export D; bot_drain_decide schema_changed; echo "DECISION $BOT_DRAIN_DECISION"; bot_handover; echo "RC $?"',
        {
            guildSupported: '1',
            pending: ['3'],
            protectedMid: ['2'],
            listeners: ['2'],
            env: {
                BOT_GUILD_HANDOVER_WAIT_SECONDS: '1',
                BOT_GUILD_HANDOVER_POLL_SECONDS: '0.1',
                BOT_SWAP_PROTECTED_WAIT_SECONDS: '1',
                BOT_SWAP_GATE_POLL_SECONDS: '0.1',
            },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /DECISION recreate/)
        assert.doesNotMatch(r.out, /kill -s WINCH lucky-bot/)
        assert.doesNotMatch(r.out, /protected session/)
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('a schema change without per-server support skips the protected wait too', () => {
    const r = handover(
        'export -f gauge; export D; bot_drain_decide schema_changed; bot_handover; echo "RC $?"',
        {
            protectedMid: ['2'],
            listeners: ['2'],
            env: {
                BOT_GUILD_HANDOVER_WAIT_SECONDS: '1',
                BOT_GUILD_HANDOVER_POLL_SECONDS: '0.1',
                BOT_SWAP_PROTECTED_WAIT_SECONDS: '1',
                BOT_SWAP_GATE_POLL_SECONDS: '0.1',
            },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.doesNotMatch(r.out, /protected session/)
        assert.match(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /RC 0/)
    } finally {
        cleanup(r)
    }
})

test('a standby that stops while servers move to it is removed and the bot recreated in place', () => {
    const r = handover(
        'export -f gauge; export D; touch "$D/new-dies"; bot_handover; echo "RC $?"',
        {
            guildSupported: '1',
            pending: ['2'],
            env: { BOT_GUILD_HANDOVER_POLL_SECONDS: '0.1' },
        },
    )
    try {
        assert.equal(r.status, 0, r.err)
        assert.match(r.out, /standby stopped while servers moved to it/)
        assert.doesNotMatch(r.out, /DOCKER stop -t 30 old1/)
        assert.match(r.out, /DOCKER rm -f new1/)
        assert.match(r.out, /RC 2/)
    } finally {
        cleanup(r)
    }
})
