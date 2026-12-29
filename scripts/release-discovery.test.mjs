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
    assert.equal(pr.with['target-branch'], 'main')
    assert.equal(pr.if, "steps.discovery.outputs.ready == 'true'")
    assert.deepEqual(workflow.on.workflow_dispatch, {})
    assert.equal(workflow.concurrency['cancel-in-progress'], false)
    assert.ok(
        steps.indexOf(pr) <
            steps.findIndex((step) => step.name?.includes('stale dependency')),
    )
})

// Execute the workflow shell with fixture responses. No gh process or network.
const release = 'bd69e79ea0e08f8e12387f8e84b7f2df3d637c2a'
const previous = '6306de257303ea700d32e17b0a6481ff0c6c0fa8'
const parent = '0677ce2a6d053e4bd6bf5d7bed52ceedfa634b31'
const tip = 'a'.repeat(40)
function discover({
    bump = false,
    tag = 'v2.124.1',
    base = release,
    current = tip,
    taggedVersion = '2.124.1',
    priorVersion = '2.124.0',
    history = [{ sha: release, parents: [{ sha: parent }] }],
} = {}) {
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
                */contents/.release-please-manifest.json?ref=${tip}) echo '{".":"2.124.1"}' ;;
                repos/test/repo/tags) echo "$TAGS" ;;
                */contents/.release-please-manifest.json?ref=${release}) echo "$TAGGED" ;;
                */contents/.release-please-manifest.json?ref=${parent}) echo "$PRIOR" ;;
                "repos/test/repo/commits?sha=${tip}&path=.release-please-manifest.json&per_page=1") echo "$HISTORY" ;;
                repos/test/repo/git/ref/heads/main) echo "$CURRENT" ;;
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
                    sha: tip,
                    files: [
                        {
                            filename: bump
                                ? '.release-please-manifest.json'
                                : 'package-lock.json',
                        },
                    ],
                }),
                TAGS: JSON.stringify([{ name: tag, commit: { sha: base } }]),
                HISTORY: JSON.stringify(history),
                TAGGED: JSON.stringify({ '.': taggedVersion }),
                PRIOR: JSON.stringify({ '.': priorVersion }),
                CURRENT: current,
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
    for (const fixture of [{ tag: 'v2.124.0' }, { history: [] }]) {
        const result = discover(fixture)
        assert.equal(result.status, 1)
        assert.doesNotMatch(result.stdout, /ready=true/)
    }
})

test('a tag at main has no changes to propose on a manual rerun', () => {
    const result = discover({
        base: tip,
        history: [{ sha: tip, parents: [{ sha: parent }] }],
    })
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /ready=true/)
})

test('a matching tag name on the prior release is still an ancestor but cannot unlock discovery', () => {
    const result = discover({ base: previous })
    assert.match(result.stdout, /latest unambiguous manifest change/)
    assert.equal(result.status, 1)
    assert.doesNotMatch(result.stdout, /ready=true/)
})

test('rejects an ambiguous merge, a wrong version and a formatting-only manifest edit', () => {
    for (const fixture of [
        {
            history: [
                { sha: release, parents: [{ sha: previous }, { sha: tip }] },
            ],
        },
        { taggedVersion: '2.124.0' },
        { priorVersion: '2.124.1' },
    ]) {
        const result = discover(fixture)
        assert.equal(result.status, 1)
        assert.doesNotMatch(result.stdout, /ready=true/)
    }
})

test('main moving after the pinned reads defers discovery to the queued push', () => {
    const result = discover({ current: 'b'.repeat(40) })
    assert.equal(result.status, 0, result.stderr)
    assert.doesNotMatch(result.stdout, /ready=true/)
    assert.match(result.stdout, /main advanced/)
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
