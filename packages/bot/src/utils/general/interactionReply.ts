import type {
    Interaction,
    ChatInputCommandInteraction,
    ButtonInteraction,
    ModalSubmitInteraction,
    StringSelectMenuInteraction,
    UserSelectMenuInteraction,
    ChannelSelectMenuInteraction,
    RoleSelectMenuInteraction,
    MentionableSelectMenuInteraction,
    InteractionReplyOptions as DjsInteractionReplyOptions,
    APIEmbed,
    JSONEncodable,
} from 'discord.js'
import { MessageFlags } from 'discord.js'
import { errorLog, debugLog, captureException } from '@lucky/shared/utils'
import { markCommandDeliveryFailure } from '../monitoring/commandOutcome'
import {
    isExpiredInteractionError,
    recordExpiredInteraction,
} from './expiredInteraction'
import { errorEmbed, infoEmbed } from './embeds'

export type ReplyableInteraction =
    | ChatInputCommandInteraction
    | ButtonInteraction
    | ModalSubmitInteraction
    | StringSelectMenuInteraction
    | UserSelectMenuInteraction
    | ChannelSelectMenuInteraction
    | RoleSelectMenuInteraction
    | MentionableSelectMenuInteraction

type InteractionReplyOptions = {
    interaction: Interaction
    content: Omit<DjsInteractionReplyOptions, 'flags'> & { ephemeral?: boolean }
}

function stripFlags<T extends object>(obj: T): Omit<T, 'flags'> {
    const { flags: _flags, ...rest } = obj as {
        flags?: unknown
        [key: string]: unknown
    }
    return rest as Omit<T, 'flags'>
}

/**
 * Convert plain text content to embed if needed
 */
function convertTextToEmbed(content: {
    content?: string
    embeds?: readonly (APIEmbed | JSONEncodable<APIEmbed>)[]
    ephemeral?: boolean
}): { content?: string; embeds: APIEmbed[]; ephemeral?: boolean } {
    if (
        content.content !== undefined &&
        content.content !== '' &&
        (content.embeds === undefined || content.embeds.length === 0)
    ) {
        const embed = content.content.toLowerCase().includes('error')
            ? errorEmbed('Error', content.content)
            : infoEmbed('Info', content.content)

        return {
            ...content,
            embeds: [embed.toJSON()],
            content: '',
        }
    }
    return {
        ...content,
        embeds: content.embeds
            ? (content.embeds.map((embed) =>
                  'toJSON' in embed ? embed.toJSON() : embed,
              ) as APIEmbed[])
            : [],
    }
}

/**
 * Handle any replyable interaction (chat-input command, button, modal, select).
 * The first answer goes out in one call: deferring first and editing right
 * after cost a second round trip to Discord (~0.5 s, p50 of 14 days) and
 * flashed "thinking..." for an answer that was already there. An interaction
 * the caller deferred is edited, an answered one gets a follow-up. Failures
 * propagate to the caller for Sentry capture.
 */
async function handleReplyableInteraction(
    interaction: ReplyableInteraction,
    content: {
        content?: string
        embeds?: readonly (APIEmbed | JSONEncodable<APIEmbed>)[]
        ephemeral?: boolean
    },
): Promise<void> {
    const processedContent = convertTextToEmbed(content)

    if (!interaction.deferred && !interaction.replied) {
        const { ephemeral, ...answer } = stripFlags(processedContent)
        try {
            await interaction.reply({
                ...answer,
                flags: ephemeral ? MessageFlags.Ephemeral : undefined,
            })
        } catch (error) {
            throw new FirstAnswerError(error)
        }
        return
    }
    try {
        if (interaction.replied) {
            await interaction.followUp(stripFlags(processedContent))
        } else {
            await interaction.editReply(stripFlags(processedContent))
        }
    } catch (error) {
        throw error
    }
}

class FirstAnswerError extends Error {
    constructor(cause: unknown) {
        super('Failed to answer interaction', { cause })
        this.name = 'FirstAnswerError'
    }
}

function recordDeliveryFailure(
    interaction: Interaction,
    error: unknown,
): boolean {
    // A 10062 after a successful defer is a failed edit, not an expired first answer.
    const expired =
        error instanceof FirstAnswerError && isExpiredInteractionError(error)
    if (
        'commandName' in interaction &&
        'replied' in interaction &&
        !interaction.replied
    ) {
        markCommandDeliveryFailure(
            interaction,
            expired ? 'InteractionExpired' : 'InteractionReplyFailed',
        )
    }
    return expired
}

export const interactionReply = async ({
    interaction,
    content,
}: InteractionReplyOptions): Promise<void> => {
    try {
        if (!isReplyableInteraction(interaction)) {
            debugLog({ message: 'Interaction does not support reply methods' })
            return
        }

        const processedContent = convertTextToEmbed(content)

        await handleReplyableInteraction(interaction, processedContent)
    } catch (error) {
        const expired = recordDeliveryFailure(interaction, error)
        if (expired) {
            recordExpiredInteraction(
                'commandName' in interaction
                    ? String(interaction.commandName)
                    : 'component',
                'guildId' in interaction ? interaction.guildId : undefined,
            )
            return
        }
        errorLog({ message: 'Error sending interaction reply:', error })

        const extras: Record<string, unknown> = {
            context: 'interaction-reply-failure',
        }

        if ('commandName' in interaction) {
            extras.command = interaction.commandName
        }
        if ('guildId' in interaction) {
            extras.guildId = interaction.guildId ?? undefined
        }
        if ('user' in interaction && interaction.user) {
            extras.userId = interaction.user.id
        }

        const sentryError =
            error instanceof Error
                ? error
                : new Error(String(error), { cause: error })

        captureException(sentryError, extras)
    }
}

function isReplyableInteraction(
    interaction: Interaction,
): interaction is ReplyableInteraction {
    return (
        interaction.isChatInputCommand() ||
        interaction.isButton() ||
        interaction.isModalSubmit() ||
        interaction.isStringSelectMenu() ||
        interaction.isUserSelectMenu() ||
        interaction.isChannelSelectMenu() ||
        interaction.isRoleSelectMenu() ||
        interaction.isMentionableSelectMenu()
    )
}
