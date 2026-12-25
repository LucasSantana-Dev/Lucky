import { SlashCommandBuilder } from '@discordjs/builders'
import {
    requireVoiceChannel,
    requireDJRoleInGuild,
} from '../../../../utils/command/commandValidations'
import type { CommandExecuteParams } from '../../../../types/CommandData'
import Command from '../../../../models/Command'
import { executePlayHandler } from './handlers/playHandler'
import { executePlayAtTop } from './queryUtils'
import { resolveGuildQueue } from '../../../../services/musicManagement/queueResolver'
import type { GuildMember } from 'discord.js'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'
import { asReplayInteraction } from '../../../../services/onboarding/playOnVoiceJoin'
import {
    playServerPlaylistFromCommand,
    SERVER_PLAYLIST_QUERY,
} from './serverPlaylistPlay'
import { parsePlayMode, playMode } from './playModes'

export default new Command({
    data: new SlashCommandBuilder()
        .setName('play')
        .setDescription(
            'Play music from YouTube, Spotify, or search for tracks',
        )
        .addStringOption((option) =>
            option
                .setName('query')
                .setDescription(
                    'Song, artist or link. Or type: dj, artist <name>, genre <name>',
                )
                .setRequired(true)
                .setAutocomplete(true),
        )
        .addStringOption((option) =>
            option
                .setName('provider')
                .setDescription('Music provider to search (default: spotify)')
                .addChoices(
                    { name: 'Spotify', value: 'spotify' },
                    { name: 'YouTube', value: 'youtube' },
                    { name: 'SoundCloud', value: 'soundcloud' },
                )
                .setRequired(false),
        )
        .addBooleanOption((option) =>
            option
                .setName('now')
                .setDescription('Play it right away, skipping the current song')
                .setRequired(false),
        ),
    category: 'music',
    execute: async (params: CommandExecuteParams): Promise<void> => {
        if (!params.interaction.guildId) {
            const { interactionReply } =
                await import('../../../../utils/general/interactionReply')
            const { createErrorEmbed } =
                await import('../../../../utils/general/embeds')
            await interactionReply({
                interaction: params.interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            'Error',
                            'This command can only be used in a server',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        const onJoin = (): Promise<void> => replayOnVoiceJoin(params)
        if (!(await requireVoiceChannel(params.interaction, { onJoin }))) return
        if (!(await requireDJRoleInGuild(params.interaction, 'preceding')))
            return

        await runPlay(params)
    },
})

/**
 * `now: true` jumps the queue and skips what is playing, the same path as
 * `/playskip`, which the hosted picker does not list. Members asked for it
 * with `/play` then `/skip` a few seconds later (29/11 server follow-up).
 */
async function runPlay(params: CommandExecuteParams): Promise<void> {
    // The "Server playlist" suggestion: the guild's favorites start the call.
    if (
        params.interaction.options.getString('query') === SERVER_PLAYLIST_QUERY
    ) {
        await playServerPlaylistFromCommand(params.client, params.interaction)
        return
    }
    const focus = parsePlayMode(params.interaction.options.getString('query'))
    if (focus) {
        await playMode(params.client, params.interaction, focus)
        return
    }
    // With no session there is nothing to skip: that is a plain /play, which
    // answers sooner and searches the better catalog first.
    const guildId = params.interaction.guildId
    if (
        params.interaction.options.getBoolean('now') === true &&
        guildId &&
        resolveGuildQueue(params.client, guildId).queue
    ) {
        await executePlayAtTop({
            client: params.client,
            interaction: params.interaction,
            skipCurrent: true,
            commandName: 'play',
        })
        return
    }
    await executePlayHandler(params)
}

/**
 * The /play a member sent from outside voice, run once they join a channel.
 * Same guards and handler as a fresh /play, through a view of the
 * interaction that posts a public follow-up instead of its spent reply.
 */
async function replayOnVoiceJoin(params: CommandExecuteParams): Promise<void> {
    const member = params.interaction.member as GuildMember | null
    const channelId = member?.voice?.channelId
    if (!channelId) return
    const t = await translatorForInteraction(params.interaction)
    const interaction = asReplayInteraction(
        params.interaction,
        t('music.errors.notInVoiceStarting', { channel: `<#${channelId}>` }),
    )
    if (!(await requireDJRoleInGuild(interaction, 'preceding'))) return
    await runPlay({ ...params, interaction })
}
