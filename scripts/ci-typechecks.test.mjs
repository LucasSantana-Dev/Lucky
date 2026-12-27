import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
const { steps, needs } = jobs.checks

test('Checks reuses both shared outputs before checking every workspace', () => {
    assert.ok(needs.includes('build-shared'))
    const upload = jobs['build-shared'].steps.find((step) =>
        step.uses?.startsWith('actions/upload-artifact@'),
    )
    assert.deepEqual(upload.with.path.trim().split('\n').sort(), [
        'packages/shared/dist',
        'packages/shared/src/generated/prisma',
    ])
    const download = steps.findIndex((step) =>
        step.uses?.startsWith('actions/download-artifact@'),
    )
    assert.ok(download >= 0)
    assert.equal(steps[download].with.name, upload.with.name)
    assert.equal(steps[download].with.path, 'packages/shared')

    for (const [name, script] of [
        ['Type check', 'type:check'],
        ['Type check specs', 'type:check:tests'],
    ]) {
        const expected = []
        for (const dir of readdirSync('packages')) {
            const path = `packages/${dir}/package.json`
            if (!existsSync(path)) continue
            const command = JSON.parse(readFileSync(path, 'utf8')).scripts?.[
                script
            ]
            if (!command) continue
            // Only the bot wraps its compiler in the local Prisma/shared build.
            expected.push(
                dir === 'bot'
                    ? `npm exec --workspace=packages/bot -- ${command.replace(/^npm run preflight && /, '')}`
                    : `npm run ${script} --workspace=packages/${dir}`,
            )
        }
        const index = steps.findIndex((step) => step.name === name)
        assert.ok(index > download)
        assert.deepEqual(
            steps[index].run.trim().split('\n').sort(),
            expected.sort(),
        )
    }
})
