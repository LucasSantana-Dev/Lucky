import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveBotVersion, resetBotVersionCache } from './botVersion'

describe('resolveBotVersion', () => {
    const originalCwd = process.cwd()

    function inDirWith(packageJson: string | null): void {
        const dir = mkdtempSync(join(tmpdir(), 'bot-version-'))
        if (packageJson !== null) {
            writeFileSync(join(dir, 'package.json'), packageJson)
        }
        process.chdir(dir)
        resetBotVersionCache()
    }

    afterEach(() => {
        process.chdir(originalCwd)
        resetBotVersionCache()
    })

    it('reads the root package.json version', () => {
        inDirWith(JSON.stringify({ version: '2.79.0' }))
        expect(resolveBotVersion()).toBe('2.79.0')
    })

    it('treats the 0.0.0 build placeholder as unknown', () => {
        inDirWith(JSON.stringify({ version: '0.0.0' }))
        expect(resolveBotVersion()).toBeNull()
    })

    it('returns null when package.json is missing', () => {
        inDirWith(null)
        expect(resolveBotVersion()).toBeNull()
    })
})
