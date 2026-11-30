import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveBotVersion, resetBotVersionCache } from './botVersion'

describe('resolveBotVersion', () => {
    const originalCwd = process.cwd()
    const createdDirs: string[] = []

    function makeTempDir(prefix: string): string {
        const dir = mkdtempSync(join(tmpdir(), prefix))
        createdDirs.push(dir)
        return dir
    }

    function inDirWith(packageJson: string | null): void {
        const dir = makeTempDir('bot-version-')
        if (packageJson !== null) {
            writeFileSync(join(dir, 'package.json'), packageJson)
        }
        process.chdir(dir)
        resetBotVersionCache()
    }

    afterEach(() => {
        process.chdir(originalCwd)
        resetBotVersionCache()
        for (const dir of createdDirs.splice(0)) {
            rmSync(dir, { recursive: true, force: true })
        }
    })

    it('reads the root package.json version', () => {
        inDirWith(JSON.stringify({ version: '2.79.0' }))
        expect(resolveBotVersion()).toBe('2.79.0')
    })

    it('reads the workspace root when started from a package directory', () => {
        const root = makeTempDir('bot-version-root-')
        writeFileSync(
            join(root, 'package.json'),
            JSON.stringify({ version: '2.80.0', workspaces: ['packages/*'] }),
        )
        const pkgDir = join(root, 'packages', 'bot')
        mkdirSync(pkgDir, { recursive: true })
        writeFileSync(
            join(pkgDir, 'package.json'),
            JSON.stringify({ version: '2.17.0' }),
        )
        process.chdir(pkgDir)
        resetBotVersionCache()
        expect(resolveBotVersion()).toBe('2.80.0')
    })

    it('treats a padded 0.0.0 placeholder as unknown', () => {
        inDirWith(JSON.stringify({ version: ' 0.0.0 ' }))
        expect(resolveBotVersion()).toBeNull()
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
