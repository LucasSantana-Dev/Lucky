import { PermissionFlagsBits } from 'discord.js'
import type { MusicCommand } from '@lucky/shared/services'
import type { CustomClient } from '../../types'
import { memberMayControlMusic } from '../../utils/command/commandValidations'

/**
 * Dashboard commands that change what plays. With a DJ role set, only the
 * role and server managers send them, the same as the slash commands and the
 * player buttons. Reading state, rating a track and the recap or 24/7
 * settings (which the dashboard gates by its own access) stay open.
 */
const DJ_COMMANDS: ReadonlySet<string> = new Set([
    'play',
    'pause',
    'resume',
    'skip',
    'previous',
    'stop',
    'volume',
    'shuffle',
    'repeat',
    'seek',
    'queue_move',
    'queue_remove',
    'queue_clear',
    'import_playlist',
])

/** Error code the dashboard turns into its own "DJ only" message. */
export const DJ_ONLY_ERROR = 'dj_only'

/** Whether the dashboard user behind `cmd` may send it. */
export async function mayControlMusic(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<boolean> {
    if (!DJ_COMMANDS.has(cmd.type)) return true
    const guild = client.guilds.cache.get(cmd.guildId)
    const member = guild
        ? (guild.members.cache.get(cmd.userId) ??
          (await guild.members.fetch(cmd.userId).catch(() => null)))
        : null
    const canManage =
        member?.permissions.has(PermissionFlagsBits.ManageGuild) ?? false
    return memberMayControlMusic(member, cmd.guildId, canManage)
}
