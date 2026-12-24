import {
    chmodSync,
    copyFileSync,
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
import { setTimeout as sleep } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'

const wrapper = fileURLToPath(new URL('./deploy-wrapper.sh', import.meta.url))
const toPosix = (p) => p.split(String.fromCharCode(92)).join('/')
const TOKEN = 'test-hook-value'
const PREVIOUS = 'log of the previous run\n'

// Runs a copy of the wrapper next to a fake deploy.sh that records its
// arguments. The log lives in the same temp dir.
function run(args, { expected = TOKEN, log = PREVIOUS } = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'lucky-deploy-wrapper-'))
    copyFileSync(wrapper, join(dir, 'deploy-wrapper.sh'))
    writeFileSync(
        join(dir, 'deploy.sh'),
        '#!/bin/bash\necho "fake deploy output"\nprintf \'%s\\n\' "$@" >"$(dirname "$0")/marker.tmp"\nmv "$(dirname "$0")/marker.tmp" "$(dirname "$0")/marker"\n',
    )
    chmodSync(join(dir, 'deploy.sh'), 0o755)
    const logFile = join(dir, 'deploy.log')
    if (log !== null) writeFileSync(logFile, log)
    const r = spawnSync(
        'bash',
        [toPosix(join(dir, 'deploy-wrapper.sh')), ...args],
        {
            encoding: 'utf8',
            env: {
                ...process.env,
                DEPLOY_WEBHOOK_SECRET: expected,
                LUCKY_DEPLOY_LOG_FILE: toPosix(logFile),
            },
        },
    )
    return {
        status: r.status,
        out: r.stdout,
        dir,
        logFile,
        marker: join(dir, 'marker'),
    }
}

async function waitFor(path, ms) {
    const deadline = Date.now() + ms
    while (!existsSync(path) && Date.now() < deadline) await sleep(20)
    return existsSync(path)
}

async function assertRefused(args, options) {
    for (const log of [PREVIOUS, null]) {
        const r = run(args, { ...options, log })
        try {
            assert.notEqual(r.status, 0)
            assert.equal(r.out, '[deploy-wrapper] ERROR: request refused\n')
            assert.equal(await waitFor(r.marker, 500), false, 'deploy started')
            if (log === null) assert.equal(existsSync(r.logFile), false)
            else assert.equal(readFileSync(r.logFile, 'utf8'), log)
        } finally {
            rmSync(r.dir, { recursive: true, force: true })
        }
    }
}

test('refuses a call with a different secret', () =>
    assertRefused(['other-value', 'abc1234']))

test('refuses a call with no secret argument', () => assertRefused([]))

test('refuses a call when DEPLOY_WEBHOOK_SECRET is empty', () =>
    assertRefused(['', 'abc1234'], { expected: '' }))

test('starts the deploy with the same arguments and appends to the log', async () => {
    const r = run([TOKEN, 'ab$(x)c1234def'])
    try {
        assert.equal(r.status, 0)
        assert.equal(await waitFor(r.marker, 5000), true, 'deploy did not run')
        assert.equal(
            readFileSync(r.marker, 'utf8'),
            `${TOKEN}\nab$(x)c1234def\n`,
        )
        const log = readFileSync(r.logFile, 'utf8')
        assert.ok(log.startsWith(PREVIOUS), 'earlier log lines are kept')
        assert.match(log, /^===== deploy run [\d-]+ [\d:]+ sha=abc1234 =====$/m)
        assert.match(log, /^fake deploy output$/m)
        assert.equal(log.includes(TOKEN), false)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})

test('empties a log over 5 MB before writing the new run', async () => {
    const r = run([TOKEN, 'abc1234'], {
        log: 'old line\n'.repeat(600_000),
    })
    try {
        assert.equal(await waitFor(r.marker, 5000), true, 'deploy did not run')
        const log = readFileSync(r.logFile, 'utf8')
        assert.match(log, /^===== deploy run .* sha=abc1234 =====\n/)
        assert.equal(log.includes('old line'), false)
    } finally {
        rmSync(r.dir, { recursive: true, force: true })
    }
})
