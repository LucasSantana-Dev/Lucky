import {
    MessageFlags,
    type ButtonInteraction,
    type ModalSubmitInteraction,
} from 'discord.js'
import { warnLog } from '@lucky/shared/utils'
import {
    openFeedbackModal,
    parseFeedbackModalCustomId,
    parseFeedbackReportCustomId,
    resolveFeedbackTranslator,
    submitFeedback,
} from '../services/feedbackService'

// Discord API error 40060: "Interaction has already been acknowledged".
const ALREADY_ACKNOWLEDGED = 40060

function discordErrorCode(error: unknown): unknown {
    return typeof error === 'object' && error !== null && 'code' in error
        ? (error as { code: unknown }).code
        : undefined
}

/**
 * "Report this" button on a command-error reply (see commandsHandler.ts's
 * replyExecutionError) and on the admin prompt. Opens the same feedback modal
 * as `/feedback`, carrying the failed command's name and its Sentry event id
 * (when available) as context (#2477). The submit is handled by
 * handleFeedbackModalSubmit below.
 */
export async function handleFeedbackReportButton(
    interaction: ButtonInteraction,
): Promise<void> {
    // No DMs (decisions/2026-06-18-in-bot-growth.md). The button only ever
    // appears on a guild command's error reply, but guard defensively anyway.
    if (!interaction.guildId) return

    const parsed = parseFeedbackReportCustomId(interaction.customId)

    const t = await resolveFeedbackTranslator(interaction)
    await openFeedbackModal(interaction, t, {
        commandName: parsed?.commandName,
        sentryEventId: parsed?.sentryEventId,
    })
}

/**
 * Submit of the feedback modal, from `/feedback` or a "Report this" button.
 * Routed on the modal's custom id, so it is handled no matter how long the
 * person took to write or which bot process receives it. The reply is
 * deferred first: storing and posting the report can take longer than the 3
 * seconds Discord gives, and a late answer shows the person an error even
 * though the report was saved, which makes them send it again.
 */
export async function handleFeedbackModalSubmit(
    interaction: ModalSubmitInteraction,
): Promise<void> {
    const context = parseFeedbackModalCustomId(interaction.customId)
    if (!context) return

    try {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    } catch (error) {
        // Already acknowledged: another process took this submit, so storing
        // it here would send the report twice.
        if (discordErrorCode(error) === ALREADY_ACKNOWLEDGED) return
        // Too late to answer: still store the report, the reply just fails.
        warnLog({ message: 'feedback: could not defer the reply', error })
    }

    const t = await resolveFeedbackTranslator(interaction)
    await submitFeedback(interaction, context, t)
}
