import { readFileSync } from 'node:fs'
import { join } from 'node:path'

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
    try {
        const packageJson = JSON.parse(
            readFileSync(join(process.cwd(), 'package.json'), 'utf8'),
        ) as { version?: unknown }
        cachedVersion =
            typeof packageJson.version === 'string' &&
            packageJson.version.trim() !== '' &&
            packageJson.version !== '0.0.0'
                ? packageJson.version.trim()
                : null
    } catch {
        cachedVersion = null
    }
    return cachedVersion
}

/** Test seam: forget the cached version. */
export function resetBotVersionCache(): void {
    cachedVersion = undefined
}
