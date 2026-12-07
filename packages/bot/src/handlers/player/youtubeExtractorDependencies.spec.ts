import { builtinModules } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

// discord-player-youtubei 3.1.0 imports simple-ytdl-core without declaring it.
// The bot loads the extractor with a dynamic import, so a missing package only
// shows up at runtime as "YouTube extractor unavailable after retries"
// (2026-10-20). simple-ytdl-core 1.2 in turn imports googlevideo (index) and
// bgutils-js (the BotGuard worker it spawns) as devDependencies only. Every
// bare import of the dist files of both packages must resolve from where the
// package is installed.
const EXTRACTOR = 'discord-player-youtubei'
const RUNTIME_FILES: Array<[string, string, string]> = [
    [EXTRACTOR, 'index.mjs', 'youtubei.js'],
    [EXTRACTOR, 'index.cjs', 'youtubei.js'],
    ['simple-ytdl-core', 'index.mjs', 'googlevideo'],
    ['simple-ytdl-core', 'index.cjs', 'googlevideo'],
    ['simple-ytdl-core', 'BotGuard/worker.mjs', 'bgutils-js'],
    ['simple-ytdl-core', 'BotGuard/worker.cjs', 'bgutils-js'],
]
// simple-ytdl-core loads mediabunny only to mux a video and an audio stream
// (downloadMultiStep). The bot never streams through simple-ytdl-core (the
// bridge overrides the extractor's createStream), so that import never runs.
// simple-ytdl-core and googlevideo still have to resolve: the extractor
// imports them when it loads.
const OPTIONAL_IMPORTS = new Set(['mediabunny', '@mediabunny/server'])

function findPackageDir(name: string, fromDir: string): string | null {
    let dir = fromDir
    while (true) {
        const candidate = path.join(dir, 'node_modules', name, 'package.json')
        if (fs.existsSync(candidate)) return path.dirname(candidate)
        const parent = path.dirname(dir)
        if (parent === dir) return null
        dir = parent
    }
}

function packageName(specifier: string): string {
    const parts = specifier.split('/')
    return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

function bareImports(source: string): string[] {
    const specifiers = [
        ...source.matchAll(/from\s+"([^"]+)"/g),
        ...source.matchAll(/require\("([^"]+)"\)/g),
        ...source.matchAll(/import\(\s*"([^"]+)"\s*\)/g),
    ].map((match) => match[1])
    return [
        ...new Set(
            specifiers
                .filter((s) => !s.startsWith('.') && !s.startsWith('node:'))
                .filter((s) => !builtinModules.includes(s))
                .map(packageName),
        ),
    ].sort()
}

describe('discord-player-youtubei runtime dependencies', () => {
    const extractorDir = findPackageDir(EXTRACTOR, __dirname)

    it('is installed', () => {
        expect(extractorDir).not.toBeNull()
    })

    it.each(RUNTIME_FILES)(
        'resolves every bare import of %s dist/%s',
        (name, file, expected) => {
            const packageDir = findPackageDir(name, extractorDir as string)
            expect(packageDir).not.toBeNull()

            const source = fs.readFileSync(
                path.join(packageDir as string, 'dist', file),
                'utf8',
            )
            const imports = bareImports(source)
            expect(imports).toContain(expected)

            const missing = imports.filter(
                (dep) =>
                    !OPTIONAL_IMPORTS.has(dep) &&
                    findPackageDir(dep, packageDir as string) === null,
            )
            expect(missing).toEqual([])
        },
    )
})
