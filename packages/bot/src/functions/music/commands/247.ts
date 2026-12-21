import { SlashCommandBuilder } from '@discordjs/builders'
import {
    MessageFlags,
    PermissionFlagsBits,
    PermissionsBitField,
    type ChatInputCommandInteraction,
} from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'
import Command from '../../../models/Command'
import type { CommandExecuteParams } from '../../../types/CommandData'
import { interactionReply } from '../../../utils/general/interactionReply'
import { requireGuild } from '../../../utils/command/commandValidations'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'
import { setStayConnected } from '../../../services/musicManagement/stayConnected'
import { createOnboardingStationRow } from '../../../handlers/onboardingStation'

type ReplyComponents = Awaited<ReturnType<typeof createOnboardingStationRow>>[]

/**
 * Manage Server check. `memberPermissions` can be missing on raw or uncached
 * guild interactions, so fall back to the member's own permissions (a
 * bitfield string on the raw API member).
 */
function canManageGuild(interaction: ChatInputCommandInteraction): boolean {
    if (interaction.memberPermissions) {
        return interaction.memberPermissions.has(
            PermissionFlagsBits.ManageGuild,
        )
    }
    const raw = interaction.member?.permissions
    if (raw === undefined || raw === null) return false
    const perms =
        typeof raw === 'string' ? new PermissionsBitField(BigInt(raw)) : raw
    return perms.has(PermissionFlagsBits.ManageGuild)
}

/**
 * 24/7 mode: Lucky stays in the voice channel when the queue ends or the
 * channel empties, instead of leaving. Playback still pauses in an empty
 * channel (discord-player's pauseOnEmpty), so it never streams to nobody.
 */
export default new Command({
    data: new SlashCommandBuilder()
        .setName('247')
        .setDescription(
            '🔁 Keep Lucky in the voice channel when the queue ends or everyone leaves',
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .addBooleanOption((option) =>
            option
                .setName('enabled')
                .setDescription('Turn 24/7 mode on or off')
                .setRequired(true),
        ),
    category: 'music',
    execute: async ({ client, interaction }: CommandExecuteParams) => {
        if (!(await requireGuild(interaction))) return
        const guildId = interaction.guildId
        if (!guildId) return
        // Acknowledge first: the settings write can outlast Discord's 3 s window.
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
        const t = await translatorForInteraction(interaction)
        const reply = (content: string, components: ReplyComponents = []) =>
            interactionReply({
                interaction,
                content: { content, components, ephemeral: true },
            })

        // Default member permissions can be overridden per role, so check again.
        if (!canManageGuild(interaction)) {
            await reply(t('music.stayConnected.needManageGuild'))
            return
        }

        const enabled = interaction.options.getBoolean('enabled', true)
        try {
            const outcome = await setStayConnected(client, guildId, enabled)
            if (!outcome.saved) {
                await reply(t('music.stayConnected.failed'))
                return
            }

            infoLog({
                message: `24/7 mode turned ${enabled ? 'on' : 'off'}`,
                data: { guildId, liveQueue: outcome.liveQueue },
            })
            // 24/7 alone never joins a channel: a guild that turns it on
            // before playing anything needs to be told how to start, and gets
            // the one-click station button to start right here. New guilds
            // that ran /247 first and heard nothing left within a minute.
            // The row only needs the guild id (and locale, when cached).
            const idle = enabled && !outcome.playing
            const idleHint = idle
                ? `\n${t('music.stayConnected.enabledIdle')}`
                : ''
            const components: ReplyComponents = idle
                ? [
                      await createOnboardingStationRow(
                          interaction.guild ?? { id: guildId },
                          '247',
                      ),
                  ]
                : []
            await reply(
                t(
                    enabled
                        ? 'music.stayConnected.enabled'
                        : 'music.stayConnected.disabled',
                ) + idleHint,
                components,
            )
        } catch (error) {
            errorLog({ message: '247: command failed', error })
            await reply(t('music.stayConnected.failed'))
        }
    },
})
