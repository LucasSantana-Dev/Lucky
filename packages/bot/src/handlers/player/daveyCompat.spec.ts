import fs from 'node:fs'
import path from 'node:path'

// Discord voice is end-to-end encrypted (DAVE). discord-voip encrypts every
// opus packet through @snazzah/davey. davey 0.2 only gets a key after
// prepareTransition/executeTransition run following each MLS commit or
// welcome; discord-voip 7.2.0 was written for 0.1 and never calls them, so
// with davey 0.2 the bot streamed audio nobody could decrypt: tracks
// "played" in the logs and the voice channel stayed silent (2.75.0,
// 2026-11-25). This guards the pairing until discord-voip catches up.

function findPackageDir(name: string, fromDir: string): string {
    let dir = fromDir
    while (true) {
        const candidate = path.join(dir, 'node_modules', name, 'package.json')
        if (fs.existsSync(candidate)) return path.dirname(candidate)
        const parent = path.dirname(dir)
        if (parent === dir) throw new Error(`${name} is not installed`)
        dir = parent
    }
}

type Pairing = 'legacy-api' | 'transitions-driven' | 'transitions-missing'

// davey without prepareTransition is the 0.1 API, which encrypts with no
// extra calls. davey with it needs discord-voip to reach the davey session.
function classifyPairing(daveyTypes: string, voipSource: string): Pairing {
    if (!/\bprepareTransition\s*\(/.test(daveyTypes)) return 'legacy-api'
    const drives =
        /session\??\.prepareTransition\(/.test(voipSource) &&
        /session\??\.executeTransition\(/.test(voipSource)
    return drives ? 'transitions-driven' : 'transitions-missing'
}

describe('classifyPairing', () => {
    const davey01 =
        'export declare class DAVESession { encryptOpus(p: Buffer): Buffer }'
    const davey02 =
        'export declare class DAVESession { prepareTransition(id: number): void; executeTransition(id: number): void }'
    const voip72 =
        'this.session.processCommit(commit); this.session.encryptOpus(p)'
    const voipFixed =
        'this.session?.prepareTransition(id); this.session?.executeTransition(id)'

    it('accepts the 0.1 API, which needs no transition calls', () => {
        expect(classifyPairing(davey01, voip72)).toBe('legacy-api')
    })

    it('rejects davey 0.2 with a discord-voip that never drives transitions', () => {
        expect(classifyPairing(davey02, voip72)).toBe('transitions-missing')
    })

    it('rejects a discord-voip that prepares but never executes', () => {
        const half = 'this.session?.prepareTransition(id)'
        expect(classifyPairing(davey02, half)).toBe('transitions-missing')
    })

    it('accepts davey 0.2 once discord-voip drives both transitions', () => {
        expect(classifyPairing(davey02, voipFixed)).toBe('transitions-driven')
    })
})

describe('DAVE voice encryption dependencies', () => {
    const voipDir = findPackageDir('discord-voip', __dirname)
    const daveyDir = findPackageDir('@snazzah/davey', voipDir)

    it('installs a davey that the installed discord-voip can key', () => {
        const daveyTypes = fs.readFileSync(
            path.join(daveyDir, 'index.d.ts'),
            'utf8',
        )
        const voipSource = fs.readFileSync(
            path.join(voipDir, 'dist', 'index.js'),
            'utf8',
        )
        expect(classifyPairing(daveyTypes, voipSource)).not.toBe(
            'transitions-missing',
        )
    })

    it('keeps the installed davey on the version the root pin names', () => {
        const rootPkg = JSON.parse(
            fs.readFileSync(
                path.join(__dirname, '../../../../../package.json'),
                'utf8',
            ),
        )
        const pinned =
            rootPkg.dependencies?.['@snazzah/davey'] ??
            rootPkg.devDependencies?.['@snazzah/davey'] ??
            rootPkg.overrides?.['@snazzah/davey']
        const installed = JSON.parse(
            fs.readFileSync(path.join(daveyDir, 'package.json'), 'utf8'),
        ).version
        expect(installed).toBe(pinned)
    })
})
