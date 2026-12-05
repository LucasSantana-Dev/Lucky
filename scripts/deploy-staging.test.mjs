import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'

const script = fileURLToPath(new URL('./deploy-staging.sh', import.meta.url))
const hooksFile = fileURLToPath(
    new URL('../deploy/hooks.json', import.meta.url),
)
const composeFile = fileURLToPath(
    new URL('../docker-compose.yml', import.meta.url),
)

// Runs deploy-staging.sh against an empty STAGING_DIR: a request that passes
// the secret gate stops right after it at "staging checkout missing", so the
// log line tells which side of the gate the run ended on.
function run(env) {
    const dir = mkdtempSync(join(tmpdir(), 'lucky-staging-'))
    try {
        const r = spawnSync('bash', [script, 'main'], {
            encoding: 'utf8',
            env: {
                PATH: process.env.PATH,
                STAGING_DIR: dir,
                STAGING_DEPLOY_LOCK_DIR: join(dir, 'deploy.lock'),
                ...env,
            },
        })
        return { status: r.status, out: `${r.stdout}${r.stderr}` }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

test('rejects a request without the secret header', () => {
    const r = run({ DEPLOY_WEBHOOK_SECRET: 'expected-value' })
    assert.equal(r.status, 1)
    assert.match(r.out, /invalid webhook secret/)
})

test('rejects a request with a wrong secret', () => {
    const r = run({
        DEPLOY_WEBHOOK_SECRET: 'expected-value',
        DEPLOY_RECEIVED_SECRET: 'wrong-value',
    })
    assert.equal(r.status, 1)
    assert.match(r.out, /invalid webhook secret/)
})

test('fails closed when the expected secret is not configured', () => {
    const r = run({ DEPLOY_RECEIVED_SECRET: 'anything' })
    assert.equal(r.status, 1)
    assert.match(r.out, /DEPLOY_WEBHOOK_SECRET not set/)
})

test('lets the matching secret through the gate', () => {
    const r = run({
        DEPLOY_WEBHOOK_SECRET: 'expected-value',
        DEPLOY_RECEIVED_SECRET: 'expected-value',
    })
    assert.doesNotMatch(r.out, /invalid webhook secret/)
    assert.match(r.out, /staging checkout missing/)
})

test('no hook lets a request header set the expected secret', () => {
    const hooks = JSON.parse(readFileSync(hooksFile, 'utf8'))
    for (const hook of hooks) {
        for (const e of hook['pass-environment-to-command'] ?? []) {
            assert.notEqual(
                e.envname,
                'DEPLOY_WEBHOOK_SECRET',
                `hook ${hook.id} maps ${e.name} onto DEPLOY_WEBHOOK_SECRET`,
            )
        }
    }
})

test('the webhook does not run in verbose mode', () => {
    // Verbose mode logs the environment handed to each hook command, which
    // carries the X-Webhook-Secret header value.
    const compose = readFileSync(composeFile, 'utf8')
    const service = compose
        .split(/\n    webhook:\n/)[1]
        ?.split(/\n    [a-z][\w-]*:\n/)[0]
    assert.ok(service, 'webhook service not found in docker-compose.yml')
    const command = service.match(/command: >\n((?:\s{12}.*\n)+)/)?.[1] ?? ''
    assert.match(command, /-hooks /)
    assert.doesNotMatch(command, /-verbose/)
})
