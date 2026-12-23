import type {
    ChatInputCommandInteraction,
    MessageComponentInteraction,
    MessageContextMenuCommandInteraction,
} from 'discord.js'
import { infoLog, warnLog } from '@lucky/shared/utils'
import { commandDurationSeconds, commandsTotal } from './prometheus'
import { getCommandEventBuffer } from './commandEventBuffer'
import type { CommandKind, CommandOutcome } from './commandOutcome'
import { takeCommandTiming } from './commandTiming'

const UNKNOWN_COMMAND = 'unknown'
const WARN_INTERVAL_MS = 60_000
let lastWarnAt = Number.NEGATIVE_INFINITY

export type RecordCommandEventParams = {
    interaction:
        | ChatInputCommandInteraction
        | MessageContextMenuCommandInteraction
        | MessageComponentInteraction
    kind: CommandKind
    outcome: CommandOutcome
    startedAt: number
    /** False when the command was not registered: the label becomes "unknown". */
    known: boolean
    errorClass?: string
    /**
     * Bounded label for interactions without a commandName (components). Must
     * be a fixed family name, never a raw customId.
     */
    commandName?: string
}

const readSubcommand = (
    interaction: RecordCommandEventParams['interaction'],
): string | null => {
    const options = (interaction as ChatInputCommandInteraction).options
    return options?.getSubcommand?.(false) ?? null
}

// The music panel's button ids are a fixed set (music_skip, music_stop...),
// so they can go in the log without growing its cardinality; any other
// customId stays out, since some carry ids or pages. What follows a colon is
// an id ("music_play_now:<track>") and is dropped.
const PANEL_BUTTON_ID = /^music_[a-z_]{2,30}$/

function panelButtonOf(
    interaction: RecordCommandEventParams['interaction'],
): string | undefined {
    const customId = (interaction as { customId?: unknown }).customId
    if (typeof customId !== 'string') return undefined
    const button = customId.split(':', 1)[0] ?? ''
    return PANEL_BUTTON_ID.test(button) ? button : undefined
}

// One log line per command, so Sentry can split a slow command into Discord's
// hand-over, the first answer and the rest (see commandTiming.ts). Kept apart
// from the row and metrics: a logging failure must not touch either.
function logCommandTiming(
    command: string,
    kind: CommandKind,
    outcome: CommandOutcome,
    latencyMs: number,
    interaction: RecordCommandEventParams['interaction'],
    startedAt: number,
): void {
    try {
        infoLog({
            message: 'Command timing',
            data: {
                command,
                kind,
                outcome,
                totalMs: Math.round(latencyMs),
                button: panelButtonOf(interaction),
                ...takeCommandTiming(interaction, startedAt),
            },
        })
    } catch {
        // Timing is best effort.
    }
}

/**
 * Records one command event (buffer row + Prometheus). Never throws and never
 * alters the interaction reply: any failure is counted nowhere else, so it is
 * surfaced through a rate-limited warnLog.
 */
export function recordCommandEvent(params: RecordCommandEventParams): void {
    try {
        const {
            interaction,
            kind,
            outcome,
            startedAt,
            known,
            errorClass,
            commandName,
        } = params
        const command = known
            ? (commandName ??
              (interaction as ChatInputCommandInteraction).commandName ??
              UNKNOWN_COMMAND)
            : UNKNOWN_COMMAND
        const latencyMs = Math.max(0, Date.now() - startedAt)

        getCommandEventBuffer().push({
            occurredAt: new Date(),
            guildId: interaction.guild?.id ?? null,
            userId: interaction.user.id,
            command,
            subcommand: known ? readSubcommand(interaction) : null,
            kind,
            outcome,
            latencyMs: Math.round(latencyMs),
            errorClass: errorClass ?? null,
            shardId:
                interaction.guild?.shardId ??
                interaction.client?.shard?.ids?.[0] ??
                0,
        })

        // Metrics last: a metrics client throw must never skip the DB row.
        commandsTotal.inc({ command, kind, outcome })
        commandDurationSeconds.observe({ command }, latencyMs / 1000)

        logCommandTiming(
            command,
            kind,
            outcome,
            latencyMs,
            interaction,
            startedAt,
        )
    } catch (error) {
        const now = Date.now()
        if (now - lastWarnAt < WARN_INTERVAL_MS) return
        lastWarnAt = now
        warnLog({
            message: 'Failed to record command event',
            error,
        })
    }
}
