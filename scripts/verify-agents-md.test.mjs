// AGENTS.md is the instruction file Codex (and other agents) load for this
// repo. It drifts quietly: a script gets renamed, a hard rule is edited out,
// the skills link breaks. These checks fail CI (`npm run test:scripts`) when
// that happens.
import assert from 'node:assert/strict'
import {
    existsSync,
    lstatSync,
    readFileSync,
    readdirSync,
    readlinkSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const agents = readFileSync(join(ROOT, 'AGENTS.md'), 'utf8')
const scripts = JSON.parse(
    readFileSync(join(ROOT, 'package.json'), 'utf8'),
).scripts

export function npmRunNames(markdown) {
    const names = new Set()
    for (const m of markdown.matchAll(/npm run ([\w:.-]+)/g)) names.add(m[1])
    return [...names]
}

test('npmRunNames finds each script once', () => {
    assert.deepEqual(
        npmRunNames('`npm run a:b` and npm run c -- x, npm run a:b'),
        ['a:b', 'c'],
    )
})

test('every npm script named in AGENTS.md exists in package.json', () => {
    const names = npmRunNames(agents)
    assert.ok(names.length > 5, 'expected AGENTS.md to name the check commands')
    const missing = names.filter((n) => !(n in scripts))
    assert.deepEqual(missing, [], `AGENTS.md names missing scripts: ${missing}`)
})

test('AGENTS.md keeps every hard rule', () => {
    const rules = [
        'No AI credit, anywhere.',
        "Never act on someone else's PR.",
        'No deploys.',
        'Check state before you change it.',
        'No destructive commands:',
        'No secrets in the repo:',
        'No spending.',
        'No em-dash or en-dash',
    ]
    const dropped = rules.filter((r) => !agents.includes(r))
    assert.deepEqual(
        dropped,
        [],
        `hard rules missing from AGENTS.md: ${dropped}`,
    )
})

test('AGENTS.md has no em-dash or en-dash', () => {
    assert.equal(/[\u2013\u2014]/.test(agents), false)
})

test('.agents/skills links to the project skills and each skill loads', () => {
    const link = join(ROOT, '.agents/skills')
    assert.ok(
        lstatSync(link).isSymbolicLink(),
        '.agents/skills must be a symlink',
    )
    assert.equal(readlinkSync(link), '../.claude/skills')
    const skills = readdirSync(link, { withFileTypes: true }).filter((d) =>
        d.isDirectory(),
    )
    assert.ok(skills.length > 0, 'no skills found through .agents/skills')
    for (const dir of skills) {
        const file = join(link, dir.name, 'SKILL.md')
        assert.ok(existsSync(file), `${dir.name} has no SKILL.md`)
        const front = readFileSync(file, 'utf8').split(/^---$/m)[1] ?? ''
        const name = front.match(/^name:\s*(.+)$/m)?.[1]?.trim()
        const description = front.match(/^description:\s*(.+)$/m)?.[1]?.trim()
        assert.ok(
            name && name.length <= 64,
            `${dir.name}: name missing or over 64 chars`,
        )
        assert.ok(description, `${dir.name}: description missing`)
    }
})
