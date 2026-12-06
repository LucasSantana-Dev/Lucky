import { warnLog } from '@lucky/shared/utils'

/**
 * Slash commands of the server management tools (moderation, automod, logs,
 * roles, levels, giveaways, reminders, birthdays, tickets, Twitch, auto
 * messages, embeds, batch jobs). They are being retired: 0 uses in 30 days
 * (reports/2026-12-06-simplificacao.md). While the global MANAGEMENT_SUITE
 * flag is off they are not registered anywhere (commandFeatureFlags.ts) and
 * the rest of the suite (event handlers and schedulers) stays off.
 */
export const MANAGEMENT_COMMAND_NAMES: readonly string[] = [
    // moderation
    'ban',
    'batch-resume',
    'bulk-kick',
    'bulk-remove-role',
    'case',
    'cases',
    'digest',
    'history',
    'kick',
    'lockdown',
    'mute',
    'purge',
    'slowmode',
    'unban',
    'unmute',
    'warn',
    // automod
    'automod',
    // management
    'automessage',
    'autorole',
    'cleanup',
    'embed',
    'guildconfig',
    'logging',
    'serversetup',
    'twitch-follower-role',
    'twitch-subscriber-role',
    // general
    'afk',
    'birthday',
    'giveaway',
    'leaderboard',
    'level',
    'reactionrole',
    'remind',
    'roleconfig',
    'social',
    'ticket',
    'ticket-setup',
    'twitch',
    'vaga',
    'voterewards',
]

// Off until the flag is read at ready: a suite being retired never starts by
// accident on a boot that could not read it.
let enabled = false
let resolveRead: (value: boolean) => void = () => {}
let read: Promise<boolean> = new Promise((resolve) => {
    resolveRead = resolve
})

/** Whether the server management tools run in this process. */
export function isManagementSuiteEnabled(): boolean {
    return enabled
}

/**
 * Read the global MANAGEMENT_SUITE flag. Runs once per boot, before the event
 * handlers do any work and before the schedulers start, so switching the flag
 * in /admin/flags applies on the next bot restart. A failed read keeps it off.
 * The reader is passed in so this module stays free of the database client
 * (hostedCommands.ts imports it through commandFeatureFlags.ts).
 */
export async function refreshManagementSuite(
    isEnabled: (flag: 'MANAGEMENT_SUITE') => Promise<boolean>,
): Promise<boolean> {
    try {
        enabled = await isEnabled('MANAGEMENT_SUITE')
    } catch (error: unknown) {
        warnLog({
            message: 'Failed to read MANAGEMENT_SUITE; keeping it off',
            error,
        })
        enabled = false
    }
    resolveRead(enabled)
    return enabled
}

/**
 * Resolves with the flag once this boot has read it. For work that starts on
 * the gateway ready event, which can fire before the read finishes.
 */
export function whenManagementSuiteRead(): Promise<boolean> {
    return read
}

// Test-only.
export function __setManagementSuiteForTests(value: boolean): void {
    enabled = value
    read = Promise.resolve(value)
    resolveRead = () => {}
}
