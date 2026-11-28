import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

let cachedVersion: string | null | undefined

/**
 * The release version of the running bot (root package.json, bumped by
 * release-please), without a leading "v". `null` when it cannot be read.
 *
 * Reads the file instead of `npm_package_version`: production starts the bot
 * with plain `node` from /app (no npm env), and under `npm run --workspace`
 * that variable holds the bot workspace version, which never changes.
 */
export function resolveBotVersion(): string | null {
    if (cachedVersion !== undefined) return cachedVersion
    const version = readRootPackageJson()?.version
    const trimmed = typeof version === 'string' ? version.trim() : ''
    cachedVersion = trimmed !== '' && trimmed !== '0.0.0' ? trimmed : null
    return cachedVersion
}

type PackageJson = { version?: unknown; workspaces?: unknown }

function readPackageJson(dir: string): PackageJson | null {
    try {
        return JSON.parse(
            readFileSync(join(dir, 'package.json'), 'utf8'),
        ) as PackageJson
    } catch {
        return null
    }
}

/** Walks up from the working directory to the monorepo root (the
 * package.json with `workspaces`), so a boot from packages/bot under
 * `npm run --workspace` still reads the release version. Falls back to the
 * nearest package.json (production runs from /app, the root itself). */
function readRootPackageJson(): PackageJson | null {
    let dir = process.cwd()
    let nearest: PackageJson | null = null
    for (let depth = 0; depth < 5; depth++) {
        const pkg = readPackageJson(dir)
        if (pkg) {
            if (pkg.workspaces) return pkg
            nearest ??= pkg
        }
        const parent = dirname(dir)
        if (parent === dir) break
        dir = parent
    }
    return nearest
}

/** Test seam: forget the cached version. */
export function resetBotVersionCache(): void {
    cachedVersion = undefined
}
