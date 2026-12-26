import {
    Collection,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    type ChatInputCommandInteraction,
    type MessageContextMenuCommandInteraction,
    PermissionsBitField,
} from 'discord.js'
import { errorLog, debugLog, captureException } from '@lucky/shared/utils'
import { recordWithCooldown, emitAlert } from '@lucky/shared/utils/alerts'
import { featureToggleService } from '@lucky/shared/services'
import type { FeatureToggleName } from '@lucky/shared/types'
import type { CustomClient } from '../types'
import type Command from '../models/Command'
import type ContextMenuCommand from '../models/ContextMenuCommand'
import type { CommandCategory } from '../config/constants'
import { interactionReply } from '../utils/general/interactionReply'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { monitorCommandExecution } from '../utils/monitoring'
import { translatedUserFriendlyError } from '../utils/general/friendlyError'
import { recordCommandEvent } from '../utils/monitoring/recordCommandEvent'
import { noteGateMs } from '../utils/monitoring/commandTiming'
import {
    classifyOutcome,
    takeCommandOutcome,
    type ClassifiedOutcome,
    type CommandKind,
    type CommandStopReason,
} from '../utils/monitoring/commandOutcome'
import { buildFeedbackReportCustomId } from '../services/feedbackService'
import { maybeAskAdminForFeedback } from '../services/onboarding/adminFeedbackPrompt'
import { maybeSendTasteTip } from '../services/onboarding/tasteTip'
import { scheduleMusicReplyCleanup } from './player/replyCleanup'
import {
    isManagementSuiteEnabled,
    MANAGEMENT_COMMAND_NAMES,
} from '../config/managementSuite'

const MANAGEMENT_COMMANDS: ReadonlySet<string> = new Set(
    MANAGEMENT_COMMAND_NAMES,
)

const CATEGORY_FLAG_MAP: Partial<Record<CommandCategory, FeatureToggleName>> = {
    moderation: 'MODERATION',
    automod: 'AUTOMOD',
}

/**
 * Single commands behind a flag of their own. AUTO_MESSAGES used to gate the
 * whole management category, so switching it off also took /settings,
 * /serversetup, /cleanup and the rest down with it.
 */
export const COMMAND_FLAG_MAP: Readonly<Record<string, FeatureToggleName>> = {
    automessage: 'AUTO_MESSAGES',
    embed: 'EMBED_BUILDER',
    lastfm: 'LASTFM_INTEGRATION',
}

/**
 * Subcommands of a flagged command that stay usable with its flag off, so a
 * server can still see and clean up what it set up before (as
 * `/playlist collaborative disable` does).
 */
const UNGATED_SUBCOMMANDS: Readonly<Record<string, readonly string[]>> = {
    automessage: ['list'],
    embed: ['list', 'delete'],
    lastfm: ['status'],
}

const isUngatedSubcommand = (
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
): boolean => {
    if (!interaction.isChatInputCommand?.()) return false
    const allowed = Object.hasOwn(UNGATED_SUBCOMMANDS, interaction.commandName)
        ? UNGATED_SUBCOMMANDS[interaction.commandName]
        : undefined
    if (!allowed) return false
    const sub = interaction.options.getSubcommand(false)
    return sub !== null && allowed.includes(sub)
}

type ExecuteCommandParams = {
    interaction: ChatInputCommandInteraction
    client: CustomClient
}

type SetCommandsParams = {
    client: CustomClient
    commands: Command[]
}

type SetContextMenusParams = {
    client: CustomClient
    contextMenus: ContextMenuCommand[]
}

type ExecuteContextMenuParams = {
    interaction: MessageContextMenuCommandInteraction
    client: CustomClient
}

type GroupCommandsParams = {
    commands: Command[]
}

/**
 * Verify the bot has every permission the command declares. Replies with an
 * ephemeral, human-readable error and returns false when any is missing.
 * Shared by slash commands and context-menu commands so both enforce the
 * permission contract identically.
 */
const enforceBotPermissions = async (
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
    botPermissions: bigint[] | undefined,
): Promise<boolean> => {
    if (!botPermissions?.length) return true

    const appPermissions = interaction.appPermissions
    const missingPerms = botPermissions.filter(
        (perm) => !appPermissions?.has(perm),
    )
    if (missingPerms.length === 0) return true

    const permissionNames = new PermissionsBitField(
        missingPerms.reduce((acc, perm) => acc | perm, 0n),
    ).toArray()
    const readablePerm = permissionNames.join(', ')

    debugLog({
        message: `Command ${interaction.commandName} missing permissions: ${readablePerm}`,
    })

    const t = await translatorForInteraction(interaction)
    await interactionReply({
        interaction,
        content: {
            content: t('general.errors.missingBotPermission', {
                count: permissionNames.length,
                permissions: readablePerm,
            }),
            ephemeral: true,
        },
    })
    return false
}

/**
 * Resolve the feature toggle for a command (its own flag first, else its
 * category's). Replies with an ephemeral "disabled" notice and returns false
 * when it is gated off; returns true when enabled or ungated. Shared by
 * slash + context-menu execution.
 */
const isFeatureEnabledOrReply = async (
    category: CommandCategory,
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
): Promise<boolean> => {
    const name = interaction.commandName
    // A retired server management command can still arrive until Discord
    // drops its stale registration: answer that it is off.
    if (MANAGEMENT_COMMANDS.has(name) && !isManagementSuiteEnabled()) {
        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                content: t('general.errors.featureDisabled'),
                ephemeral: true,
            },
        })
        return false
    }
    if (
        Object.hasOwn(COMMAND_FLAG_MAP, name) &&
        isUngatedSubcommand(interaction)
    )
        return true
    const flag = Object.hasOwn(COMMAND_FLAG_MAP, name)
        ? COMMAND_FLAG_MAP[name]
        : CATEGORY_FLAG_MAP[category]
    if (!flag) return true

    const isEnabled = await featureToggleService.isEnabled(flag, {
        guildId: interaction.guild?.id ?? undefined,
        userId: interaction.user.id,
    })
    if (!isEnabled) {
        const t = await translatorForInteraction(interaction)
        await interactionReply({
            interaction,
            content: {
                content: t('general.errors.featureDisabled'),
                ephemeral: true,
            },
        })
    }
    return isEnabled
}

/**
 * "Report this" button attached to a command-error reply, carrying the failed
 * command's name and its Sentry event id (when available) so the follow-up
 * feedback modal (#2477) arrives with context instead of a bare complaint.
 * Routed by feedbackButtonHandler.ts via the `feedback_report:` prefix.
 */
const buildReportThisRow = (
    commandName: string,
    sentryEventId: string | undefined,
    label: string,
): ActionRowBuilder<ButtonBuilder> =>
    new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(
                buildFeedbackReportCustomId(commandName, sentryEventId),
            )
            .setLabel(label)
            .setStyle(ButtonStyle.Secondary),
    )

/**
 * Uniform failure handling for an interaction execution: log, capture to
 * Sentry with context, and surface a user-friendly ephemeral error with a
 * "Report this" button. Shared by slash + context-menu execution.
 */
const replyExecutionError = async (
    error: unknown,
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
    context: string,
): Promise<void> => {
    errorLog({
        message: `Error executing ${interaction.commandName}:`,
        error,
    })
    const sentryEventId = captureException(
        error instanceof Error ? error : new Error(String(error)),
        {
            context,
            command: interaction.commandName,
            guildId: interaction.guild?.id ?? undefined,
            userId: interaction.user.id,
        },
    )
    // Guild-only: the button's modal replies with a "guild only" error for a
    // DM interaction (submitFeedback checks guildId), so a DM error reply
    // would advertise a dead-end action. Only attach it where it works.
    try {
        const components = interaction.guild
            ? [
                  buildReportThisRow(
                      interaction.commandName,
                      sentryEventId,
                      (await translatorForInteraction(interaction))(
                          'general.errors.reportButton',
                      ),
                  ),
              ]
            : []
        await interactionReply({
            interaction,
            content: {
                content: translatedUserFriendlyError(
                    error,
                    await translatorForInteraction(interaction),
                ),
                ephemeral: true,
                components,
            },
        })
    } catch (replyError) {
        errorLog({ message: 'Error sending error message:', error: replyError })
    }
}

type DispatchTarget = {
    category: CommandCategory
    botPermissions?: bigint[]
}

/**
 * Shared gate chain for slash and context-menu dispatch. Returns the stop
 * reason when the interaction was answered by a gate instead of the command.
 */
const runGates = async (
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
    target: DispatchTarget,
): Promise<CommandStopReason | null> => {
    if (!(await isFeatureEnabledOrReply(target.category, interaction))) {
        return 'feature_disabled'
    }
    if (!(await enforceBotPermissions(interaction, target.botPermissions))) {
        return 'missing_bot_permissions'
    }
    return null
}

type HandledSignal = { error?: unknown; reason?: CommandStopReason }

const recordHandled = (
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction,
    kind: CommandKind,
    startedAt: number,
    known: boolean,
    signal: HandledSignal,
    marked?: ClassifiedOutcome,
): void => {
    try {
        const { outcome, errorClass } = marked ?? classifyOutcome(signal)
        recordCommandEvent({
            interaction,
            kind,
            outcome,
            startedAt,
            known,
            errorClass,
        })
    } catch (recordError) {
        errorLog({
            message: 'Error recording command event:',
            error: recordError,
        })
    }
}

type DispatchParams = {
    interaction:
        ChatInputCommandInteraction | MessageContextMenuCommandInteraction
    client: CustomClient
    kind: CommandKind
    label: string
    target: (DispatchTarget & { execute: unknown }) | undefined
    failureTag: string
}

/**
 * Shared slash/context dispatch: gates, execute, error reply, and exactly one
 * recorded event. Recording happens outside the try so a recorder bug cannot
 * add a second error event or error reply for a command that already ran.
 */
const dispatchAndRecord = async ({
    interaction,
    client,
    kind,
    label,
    target,
    failureTag,
}: DispatchParams): Promise<void> => {
    const startedAt = Date.now()
    let known = false
    let signal: HandledSignal = {}
    try {
        if (!target) {
            debugLog({
                message: `${label} not found: ${interaction.commandName}`,
            })
            signal = { reason: 'not_found' }
        } else {
            known = true
            const gatesStartedAt = Date.now()
            const stopped = await runGates(interaction, target)
            noteGateMs(interaction.id, Date.now() - gatesStartedAt)
            if (stopped) {
                signal = { reason: stopped }
            } else {
                debugLog({
                    message: `Executing ${label.toLowerCase()}: ${interaction.commandName}`,
                })
                await (
                    target.execute as (p: {
                        interaction: unknown
                        client: CustomClient
                    }) => Promise<unknown>
                )({ interaction, client })
            }
        }
    } catch (error) {
        signal = { error }
        await replyExecutionError(error, interaction, failureTag)
    }
    // A thrown error wins. A gate reason wins only if its reply did not fail.
    const marked = takeCommandOutcome(interaction)
    const preferSignal =
        'error' in signal ||
        (signal.reason !== undefined && marked?.outcome !== 'error')
    recordHandled(
        interaction,
        kind,
        startedAt,
        known,
        signal,
        preferSignal ? undefined : marked,
    )
    // Public music replies leave the channel after a while, so they do not
    // push the music panel out of reach.
    if (kind === 'slash' && known && target?.category === 'music') {
        void scheduleMusicReplyCleanup(
            interaction as ChatInputCommandInteraction,
        )
    }
    // After everything else, and only for a slash command that went well.
    const wentWell =
        known &&
        !preferSignal &&
        (marked === undefined || marked.outcome === 'ok')
    if (kind === 'slash' && wentWell) {
        // One follow-up per command at most: the taste tip waits its turn
        // when the admin question went out.
        const slash = interaction as ChatInputCommandInteraction
        void maybeAskAdminForFeedback(slash).then((asked) =>
            asked ? false : maybeSendTasteTip(slash),
        )
    }
}

function localesOf(interaction: {
    locale?: string | null
    guild?: { preferredLocale?: string | null } | null
}): { guildLocale?: string | null; userLocale?: string | null } {
    return {
        guildLocale: interaction.guild?.preferredLocale,
        userLocale: interaction.locale,
    }
}

export const executeCommand = async ({
    interaction,
    client,
}: ExecuteCommandParams): Promise<void> => {
    const guildId = interaction.guild?.id ?? 'dm'
    const userId = interaction.user.id

    monitorCommandExecution(
        interaction.commandName,
        userId,
        interaction.guild?.id,
        localesOf(interaction),
    )

    const spamKey = `cmd-spam:${guildId}:${userId}`
    if (recordWithCooldown(spamKey, 10_000, 10, 5 * 60_000)) {
        void emitAlert({
            title: '⚠️ Command spam detected',
            description: `User \`${userId}\` triggered 10+ commands in 10 seconds`,
            color: 'warning',
            fields: [
                { name: 'Guild', value: guildId },
                { name: 'User', value: userId },
                { name: 'Last command', value: interaction.commandName },
            ],
        })
    }

    await dispatchAndRecord({
        interaction,
        client,
        kind: 'slash',
        label: 'Command',
        target: client.commands.get(interaction.commandName),
        failureTag: 'command-execution-failure',
    })
}

export const executeContextMenu = async ({
    interaction,
    client,
}: ExecuteContextMenuParams): Promise<void> => {
    monitorCommandExecution(
        interaction.commandName,
        interaction.user.id,
        interaction.guild?.id,
        localesOf(interaction),
    )

    await dispatchAndRecord({
        interaction,
        client,
        kind: 'context',
        label: 'Context menu',
        target: client.contextMenus.get(interaction.commandName),
        failureTag: 'context-menu-execution-failure',
    })
}

export async function setCommands({
    client,
    commands,
}: SetCommandsParams): Promise<void> {
    try {
        debugLog({ message: 'Setting commands in client collection...' })

        client.commands = new Collection()

        for (const command of commands) {
            if (command.data.name) {
                client.commands.set(command.data.name, command)
            }
        }

        debugLog({ message: `Loaded ${client.commands.size} commands` })
    } catch (error) {
        errorLog({ message: 'Error setting commands:', error })
        throw error
    }
}

export async function setContextMenus({
    client,
    contextMenus,
}: SetContextMenusParams): Promise<void> {
    try {
        debugLog({ message: 'Setting context menus in client collection...' })

        client.contextMenus = new Collection()

        for (const contextMenu of contextMenus) {
            if (contextMenu.data.name) {
                client.contextMenus.set(contextMenu.data.name, contextMenu)
            }
        }

        debugLog({
            message: `Loaded ${client.contextMenus.size} context menus`,
        })
    } catch (error) {
        errorLog({ message: 'Error setting context menus:', error })
        throw error
    }
}

export const groupCommands = ({ commands }: GroupCommandsParams): Command[] => {
    try {
        const validCommands = commands.filter((cmd) => {
            if (!cmd?.data?.name || !cmd?.execute) {
                errorLog({
                    message: `Invalid command found during grouping: ${cmd?.data?.name || 'unknown'}`,
                })
                return false
            }
            return true
        })

        return validCommands
    } catch (error) {
        errorLog({ message: 'Error grouping commands:', error })
        return []
    }
}
