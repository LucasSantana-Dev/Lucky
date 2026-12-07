// bot_schema_state (scripts/deploy.sh) decides whether a deploy counts as a
// schema change, which skips the per-server handover. Only a new migration
// should count: v2.107.0 lost the handover to an edit of schema.prisma alone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const deploySh = readFileSync(
    fileURLToPath(new URL('./deploy.sh', import.meta.url)),
    'utf8',
)
const fn = deploySh.match(/^bot_schema_state\(\) \{\n[\s\S]*?\n\}\n/m)?.[0]

function git(dir, ...args) {
    return execFileSync('git', ['-C', dir, ...args], {
        encoding: 'utf8',
        env: {
            ...process.env,
            GIT_AUTHOR_NAME: 't',
            GIT_AUTHOR_EMAIL: 't@t',
            GIT_COMMITTER_NAME: 't',
            GIT_COMMITTER_EMAIL: 't@t',
        },
    }).trim()
}

function repo() {
    const dir = mkdtempSync(join(tmpdir(), 'schema-state-'))
    git(dir, 'init', '-q')
    mkdirSync(join(dir, 'prisma/migrations/1_init'), { recursive: true })
    writeFileSync(join(dir, 'prisma/schema.prisma'), 'model A { id Int @id }\n')
    writeFileSync(join(dir, 'prisma/migrations/1_init/migration.sql'), 'x;\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'init')
    return { dir, base: git(dir, 'rev-parse', 'HEAD') }
}

function state(dir, runningSha, deployedSha) {
    const script = `
docker() { printf 'COMMIT_SHA=%s\\n' "$RUNNING_SHA"; }
${fn}
bot_schema_state`
    return execFileSync('bash', ['-c', script], {
        encoding: 'utf8',
        env: {
            ...process.env,
            DEPLOY_DIR: dir,
            DEPLOYED_SHA: deployedSha,
            RUNNING_SHA: runningSha,
        },
    }).trim()
}

test('bot_schema_state is found in deploy.sh', () => {
    assert.ok(fn, 'bot_schema_state() not found in scripts/deploy.sh')
})

test('an edit to schema.prisma alone is not a schema change', () => {
    const { dir, base } = repo()
    writeFileSync(
        join(dir, 'prisma/schema.prisma'),
        'model A { id Int @id }\n// dropped a field\n',
    )
    git(dir, 'commit', '-qam', 'model only')
    assert.equal(state(dir, base, git(dir, 'rev-parse', 'HEAD')), '')
})

test('a new migration is a schema change', () => {
    const { dir, base } = repo()
    mkdirSync(join(dir, 'prisma/migrations/2_next'))
    writeFileSync(join(dir, 'prisma/migrations/2_next/migration.sql'), 'y;\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-qm', 'migration')
    assert.equal(
        state(dir, base, git(dir, 'rev-parse', 'HEAD')),
        'schema_changed',
    )
})

test('an unknown running commit counts as a schema change', () => {
    const { dir, base } = repo()
    assert.equal(state(dir, 'not-a-sha', base), 'schema_changed')
})
