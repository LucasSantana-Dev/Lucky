import type { FeatureToggleName } from '@lucky/shared/types'
import { warnLog } from '@lucky/shared/utils'
import { MANAGEMENT_COMMAND_NAMES } from './managementSuite'

/**
 * Commands that only exist while a feature flag is on. With the flag off
 * globally the command is not registered, is left out of `/help` and the
 * command count, and its handler answers that the feature is off (in case
 * the flag is switched after boot, before the next registration).
 */
export const COMMAND_FEATURE_FLAGS: Readonly<
    Record<string, FeatureToggleName>
> = {
    spotify: 'SPOTIFY_INTEGRATION',
    ...Object.fromEntries(
        MANAGEMENT_COMMAND_NAMES.map((name) => [name, 'MANAGEMENT_SUITE']),
    ),
}

let hiddenCommands: ReadonlySet<string> = new Set(
    Object.keys(COMMAND_FEATURE_FLAGS),
)

/** Whether a command is hidden because its feature flag is off. */
export function isCommandHiddenByFeature(commandName: string): boolean {
    return hiddenCommands.has(commandName)
}

/**
 * Re-read the flags behind `COMMAND_FEATURE_FLAGS` with `isEnabled` (the
 * global flag state). Runs before command registration. A flag that cannot be
 * read keeps its command hidden. The reader is passed in so this module stays
 * free of the database client (hostedCommands.ts imports it).
 */
export async function refreshFeatureHiddenCommands(
    isEnabled: (flag: FeatureToggleName) => Promise<boolean>,
): Promise<void> {
    const next = new Set<string>()
    await Promise.all(
        Object.entries(COMMAND_FEATURE_FLAGS).map(async ([name, flag]) => {
            try {
                const enabled = await isEnabled(flag)
                if (!enabled) next.add(name)
            } catch (error: unknown) {
                warnLog({
                    message:
                        'Failed to read the feature flag of a command; hiding it',
                    error,
                    data: { name, flag },
                })
                next.add(name)
            }
        }),
    )
    hiddenCommands = next
}

// Test-only: back to the boot state (every gated command hidden).
export function __resetFeatureHiddenCommandsForTests(): void {
    hiddenCommands = new Set(Object.keys(COMMAND_FEATURE_FLAGS))
}
