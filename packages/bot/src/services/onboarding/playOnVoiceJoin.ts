import type {
    ChatInputCommandInteraction,
    Client,
    InteractionEditReplyOptions,
    InteractionReplyOptions,
    Message,
    VoiceState,
} from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'

/**
 * How long a refused /play waits for its member to join voice. Well inside
 * the 15 minutes an interaction token stays valid for follow-ups.
 */
export const PENDING_PLAY_TTL_MS = 3 * 60 * 1000

type PendingPlay = {
    run: () => Promise<void>
    timer: ReturnType<typeof setTimeout>
}

// One per member per guild: a second refused /play replaces the first, so
// joining plays the latest request only.
const pendingPlays = new Map<string, PendingPlay>()

function pendingKey(guildId: string, userId: string): string {
    return `${guildId}:${userId}`
}

/**
 * Remembers a /play refused because the member was outside voice, to run it
 * once they join a channel. Prod 2026-11-29: a new guild sent /play three
 * times from outside voice and removed the bot a minute later.
 */
export function registerPendingPlay(
    guildId: string,
    userId: string,
    run: () => Promise<void>,
    ttlMs = PENDING_PLAY_TTL_MS,
): void {
    const key = pendingKey(guildId, userId)
    const previous = pendingPlays.get(key)
    if (previous) clearTimeout(previous.timer)
    const timer = setTimeout(() => {
        if (pendingPlays.get(key)?.timer === timer) pendingPlays.delete(key)
    }, ttlMs)
    timer.unref?.()
    pendingPlays.set(key, { run, timer })
}

// Replays that started and have not finished, keyed like pendingPlays.
const runningPlays = new Set<string>()

/**
 * True while any member's refused /play waits in this guild, or is running
 * after its member joined: the replay can take longer than a second.
 */
export function hasPendingPlayInGuild(guildId: string): boolean {
    const prefix = `${guildId}:`
    for (const key of pendingPlays.keys()) {
        if (key.startsWith(prefix)) return true
    }
    for (const key of runningPlays) {
        if (key.startsWith(prefix)) return true
    }
    return false
}

export function takePendingPlay(
    guildId: string,
    userId: string,
): (() => Promise<void>) | null {
    const key = pendingKey(guildId, userId)
    const pending = pendingPlays.get(key)
    if (!pending) return null
    clearTimeout(pending.timer)
    pendingPlays.delete(key)
    return pending.run
}

/** Runs a member's pending /play when they go from no channel to a channel. */
export async function handlePendingPlayVoiceJoin(
    oldState: Pick<VoiceState, 'channelId'>,
    newState: Pick<VoiceState, 'channelId' | 'id'> & {
        guild: { id: string }
        member?: { user?: { bot?: boolean } } | null
    },
): Promise<boolean> {
    if (oldState.channelId || !newState.channelId) return false
    if (newState.member?.user?.bot) return false
    const run = takePendingPlay(newState.guild.id, newState.id)
    if (!run) return false
    infoLog({
        message: 'pending play: member joined voice, starting',
        data: { guildId: newState.guild.id },
    })
    const key = pendingKey(newState.guild.id, newState.id)
    runningPlays.add(key)
    try {
        await run()
    } catch (error) {
        errorLog({
            message: 'pending play: failed',
            error,
            data: { guildId: newState.guild.id },
        })
    } finally {
        runningPlays.delete(key)
    }
    return true
}

export function setupPendingPlayOnVoiceJoin(client: Client): void {
    client.on('voiceStateUpdate', (oldState, newState) => {
        void handlePendingPlayVoiceJoin(oldState, newState)
    })
}

function withoutFlags<T extends object>(options: T): T {
    const { flags: _flags, ...rest } = options as T & { flags?: unknown }
    return rest as T
}

/**
 * The refused interaction already holds its ephemeral refusal, so the play
 * handler cannot defer or edit its reply again. This view of it turns the
 * handler's defer into a public follow-up and points every later edit or
 * fetch of "the reply" at that follow-up, so the Now Playing panel lands in
 * the channel like any other /play.
 */
export function asReplayInteraction(
    interaction: ChatInputCommandInteraction,
    startingContent: string,
): ChatInputCommandInteraction {
    let followUp: Message | null = null
    let deferred = false

    const deferReply = async (): Promise<unknown> => {
        followUp = await interaction.followUp({ content: startingContent })
        deferred = true
        return followUp
    }
    const editReply = async (
        options: string | InteractionEditReplyOptions,
    ): Promise<Message> => {
        if (!followUp) await deferReply()
        const edit =
            typeof options === 'string' ? { content: options } : options
        return interaction.editReply({
            ...withoutFlags(edit),
            message: followUp ?? undefined,
        })
    }
    const fetchReply = async (): Promise<Message> => {
        if (!followUp) await deferReply()
        return interaction.fetchReply(followUp?.id)
    }
    const reply = async (
        options: string | InteractionReplyOptions,
    ): Promise<Message> =>
        interaction.followUp(
            typeof options === 'string' ? { content: options } : options,
        )

    return new Proxy(interaction, {
        get(target, property, receiver) {
            switch (property) {
                case 'deferred':
                    return deferred
                case 'replied':
                    return false
                case 'deferReply':
                    return deferReply
                case 'editReply':
                    return editReply
                case 'fetchReply':
                    return fetchReply
                case 'reply':
                    return reply
                default: {
                    const value: unknown = Reflect.get(
                        target,
                        property,
                        receiver,
                    )
                    return typeof value === 'function'
                        ? (value as (...args: unknown[]) => unknown).bind(
                              target,
                          )
                        : value
                }
            }
        },
    })
}
