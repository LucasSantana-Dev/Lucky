import {
    AttachmentBuilder,
    MessageFlags,
    type ButtonInteraction,
    type GuildMember,
} from 'discord.js'
import { errorLog, telemetryLog } from '@lucky/shared/utils'
import {
    languageForInteraction,
    translatorForInteraction,
} from '../../i18n/translatorForInteraction'
import { renderPortrait } from '@lucky/shared/services/render/portraitCard'
import { portraitLanguage } from '@lucky/shared/services/render/portraitText'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import { portraitUnlockedUntil } from '@lucky/shared/services/render/portraitAccess'
import { recallPortrait } from '../../services/portrait/portraitCache'
import {
    PORTRAIT_FILE_NAME,
    portraitFailureText,
    voteRow,
} from './commands/portrait'

/** Private messages whose share is running: a double click posts once. */
const sharing = new Set<string>()

/**
 * "Share in the channel" on the private portrait: posts the same card in the
 * channel, naming the member without pinging them. The private message loses
 * its button so the card is shared once. The vote must still count.
 */
export async function handlePortraitShareButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    const messageId = interaction.message?.id ?? interaction.id
    if (sharing.has(messageId)) {
        await interaction.deferUpdate().catch(() => undefined)
        return
    }
    sharing.add(messageId)
    try {
        await interaction.deferUpdate()
        await sharePortrait(interaction, guildId)
    } finally {
        sharing.delete(messageId)
    }
}

async function sharePortrait(
    interaction: ButtonInteraction,
    guildId: string,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    const userId = interaction.user.id
    if (!(await portraitUnlockedUntil(userId))) {
        telemetryLog('portrait', { guildId, kind: 'locked' })
        await interaction.followUp({
            content: t('music.portrait.locked'),
            components: [voteRow(t)],
            flags: MessageFlags.Ephemeral,
        })
        return
    }
    let jpeg = recallPortrait(userId, guildId)
    if (!jpeg) {
        // The card expired from memory: render it again.
        const member = interaction.member as GuildMember | null
        const result = await renderPortrait(
            userId,
            member?.displayName ?? interaction.user.displayName,
            guildId,
            portraitLanguage(await languageForInteraction(interaction)),
            { renderEnabled: isRecapRenderEnabled() },
        )
        if (!result.ok) {
            telemetryLog('portrait', { guildId, kind: result.reason })
            await reply(portraitFailureText(t, result))
            return
        }
        jpeg = result.jpeg
    }

    const channel = interaction.channel
    if (!channel?.isSendable()) {
        await reply(t('music.portrait.shareFailed'))
        return
    }
    try {
        await channel.send({
            content: t('music.portrait.shared', { user: `<@${userId}>` }),
            files: [new AttachmentBuilder(jpeg, { name: PORTRAIT_FILE_NAME })],
            allowedMentions: { parse: [] },
        })
    } catch (error) {
        errorLog({
            message: 'portrait share: send failed',
            error,
            data: { guildId },
        })
        await reply(t('music.portrait.shareFailed'))
        return
    }
    telemetryLog('portrait', { guildId, kind: 'shared' })
    await interaction.editReply({ components: [] }).catch(() => undefined)
}
