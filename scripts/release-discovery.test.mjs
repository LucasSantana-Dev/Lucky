import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const workflow = parse(
    readFileSync('.github/workflows/release-please.yml', 'utf8'),
)
const { steps } = workflow.jobs['release-please']
const actions = steps.filter((step) =>
    step.uses?.startsWith('googleapis/release-please-action@'),
)

test('publish cannot open a PR, including when the tag guard publishes instead', () => {
    const [publish, pr] = actions
    assert.equal(publish.with['skip-github-pull-request'], true)
    assert.equal(pr.with['skip-github-release'], true)
    assert.equal(pr.uses, publish.uses)
    assert.equal(pr.if, "steps.discovery.outputs.ready == 'true'")
    assert.deepEqual(workflow.on.workflow_dispatch, {})
    assert.equal(workflow.concurrency['cancel-in-progress'], false)
    assert.ok(
        steps.indexOf(pr) <
            steps.findIndex((step) => step.name?.includes('stale dependency')),
    )
})

// Execute the workflow shell with fixture responses. No gh process or network.
function discover({ bump = false, tag = 'v2.124.1', status = 'ahead' } = {}) {
    const gate = steps.find((step) => step.id === 'discovery')
    assert.ok(gate)
    return spawnSync(
        'bash',
        [
            '-c',
            `
        GITHUB_OUTPUT=$(mktemp)
        trap 'cat "$GITHUB_OUTPUT"; rm -f "$GITHUB_OUTPUT"' EXIT
        gh() {
            case "$2" in
                repos/test/repo/commits/main) echo "$TIP" ;;
                repos/test/repo/contents/.release-please-manifest.json?ref=new) echo '{".":"2.124.1"}' ;;
                repos/test/repo/tags) echo "$TAGS" ;;
                repos/test/repo/compare/old...new) echo "$STATUS" ;;
                *) echo "unexpected request $2" >&2; return 2 ;;
            esac
        }
        ${gate.run}
    `,
        ],
        {
            encoding: 'utf8',
            env: {
                PATH: process.env.PATH,
                REPO: 'test/repo',
                TIP: JSON.stringify({
                    sha: 'new',
                    files: [
                        {
                            filename: bump
                                ? '.release-please-manifest.json'
                                : 'package-lock.json',
                        },
                    ],
                }),
                TAGS: JSON.stringify([{ name: tag, commit: { sha: 'old' } }]),
                STATUS: status,
            },
        },
    )
}

test('a manifest bump at the tip cannot replay history before its tag appears', () => {
    const result = discover({ bump: true, tag: 'v2.124.0' })
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /ready=true/)
})

test('a later push including dependency changes is processed after publication', () => {
    const result = discover()
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /ready=true/)
})

test('an older visible tag or unrelated history cannot trigger discovery', () => {
    for (const fixture of [{ tag: 'v2.124.0' }, { status: 'diverged' }]) {
        const result = discover(fixture)
        assert.equal(result.status, 1)
        assert.doesNotMatch(result.stdout, /ready=true/)
    }
})

test('a tag at main has no changes to propose on a manual rerun', () => {
    const result = discover({ status: 'identical' })
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /ready=true/)
})

test('the dependency guard still rejects a stale lockfile after discovery', () => {
    const guard = steps.find((step) => step.name?.includes('stale dependency'))
    const check = (dependency) =>
        spawnSync(
            'bash',
            [
                '-c',
                `
        gh() {
            case "$1:$2" in
                pr:list) echo 42 ;;
                api:*package-lock.json?ref=release-please--branches--main) echo "$LOCK" ;;
                api:*) echo '{"version":"1","dependency":"current"}' ;;
                *) return 2 ;;
            esac
        }
        ${guard.run}
    `,
            ],
            {
                encoding: 'utf8',
                env: {
                    PATH: process.env.PATH,
                    REPO: 'test/repo',
                    LOCK: JSON.stringify({ version: '2', dependency }),
                },
            },
        )
    assert.equal(check('current').status, 0)
    const stale = check('old')
    assert.equal(stale.status, 1)
    assert.match(stale.stdout, /stale package-lock.json/)
})
