import type { CustomClient } from '../../types'
import {
    musicControlService,
    type MusicCommand,
    type MusicCommandResult,
    type MusicCommandType,
} from '@lucky/shared/services'
import { infoLog, errorLog, warnLog, debugLog } from '@lucky/shared/utils'
import { buildQueueState, emptyQueueState } from './mappers'
import * as playback from './commandHandlers'
import * as queue from './queueHandlers'
import * as settings from './settingsHandlers'
import { handleTrackVote } from './tasteHandlers'
import { createGuildWarnThrottle } from '../../utils/misc/guildWarnThrottle'
import { DJ_ONLY_ERROR, mayControlMusic } from './djGate'
import { invalidateGuildLanguage } from '../../i18n/resolveGuildLanguage'
import { isStandby } from '../../services/handover/handoverState'
import {
    isGuildHandoverInFlight,
    ownsGuild,
} from '../../services/handover/guildHandoverState'

export const HANDOVER_RETRY_ERROR =
    'Lucky is moving this server to its new version. Try again in a few seconds.'

/**
 * Per-guild deploy handover: the old bot and the standby both get every web
 * command. Only the process that plays the guild answers it (the standby
 * the guilds handed to it, the old bot the rest), so the old bot never
 * rejoins a guild the standby took. A guild in the middle of its move gets
 * a retry answer from the old bot instead of no answer at all.
 */
export function webCommandOwnership(
    guildId: string | null | undefined,
): 'handle' | 'retry' | 'ignore' {
    if (ownsGuild(guildId)) return 'handle'
    if (!isStandby() && isGuildHandoverInFlight(guildId)) return 'retry'
    return 'ignore'
}

// #2160: the periodic publish tick runs every 30s, so cap its failure warn to
// once per minute per guild instead of every tick.
const publishWarnThrottle = createGuildWarnThrottle(60_000)

type CommandHandler<T extends MusicCommandType> = (
    client: CustomClient,
    cmd: MusicCommand<T>,
) => Promise<MusicCommandResult>

/** Every command type has its handler, typed with that type's payload. */
const commandMap: { [K in MusicCommandType]: CommandHandler<K> } = {
    get_state: playback.handleGetState,
    play: playback.handlePlay,
    pause: playback.handlePause,
    resume: playback.handleResume,
    skip: playback.handleSkip,
    previous: playback.handlePrevious,
    stop: playback.handleStop,
    volume: playback.handleVolume,
    shuffle: playback.handleShuffle,
    repeat: playback.handleRepeat,
    seek: playback.handleSeek,
    queue_move: queue.handleQueueMove,
    queue_remove: queue.handleQueueRemove,
    queue_clear: queue.handleQueueClear,
    import_playlist: queue.handleImportPlaylist,
    stay_connected: settings.handleStayConnected,
    recap_channel: settings.handleRecapChannel,
    recap_off: settings.handleRecapOff,
    track_vote: handleTrackVote,
}

async function handleCommand(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<MusicCommandResult> {
    try {
        // The type comes off Redis, so an unknown one finds no handler. TS
        // cannot tie the handler to `cmd`'s own type, hence the widening.
        const handler = (
            commandMap as Partial<
                Record<string, CommandHandler<MusicCommandType>>
            >
        )[cmd.type]
        if (!handler) {
            return {
                id: cmd.id,
                guildId: cmd.guildId,
                success: false,
                error: `Unknown command: ${cmd.type}`,
                timestamp: Date.now(),
            }
        }
        if (!(await mayControlMusic(client, cmd))) {
            return {
                id: cmd.id,
                guildId: cmd.guildId,
                success: false,
                error: DJ_ONLY_ERROR,
                timestamp: Date.now(),
            }
        }
        return await handler(client, cmd)
    } catch (error) {
        errorLog({
            message: `Error handling web music command ${cmd.type}:`,
            error,
        })
        return {
            id: cmd.id,
            guildId: cmd.guildId,
            success: false,
            error: error instanceof Error ? error.message : 'Unknown error',
            timestamp: Date.now(),
        }
    }
}

let webMusicPublishInterval: ReturnType<typeof setInterval> | null = null
// A deploy standby sets the handler up early for the guilds handed to it;
// its activation then calls this again, which must not subscribe twice.
let webMusicClient: CustomClient | null = null

/** One web command: answered, answered with a retry, or left to the other bot. */
export async function onWebMusicCommand(
    client: CustomClient,
    cmd: MusicCommand,
): Promise<void> {
    debugLog({
        message: `Received web music command: ${cmd.type} for guild ${cmd.guildId}`,
    })
    const ownership = webCommandOwnership(cmd.guildId)
    if (ownership === 'ignore') return
    const result =
        ownership === 'retry'
            ? {
                  id: cmd.id,
                  guildId: cmd.guildId,
                  success: false,
                  error: HANDOVER_RETRY_ERROR,
                  timestamp: Date.now(),
              }
            : await handleCommand(client, cmd)
    await musicControlService.sendResult(result)
}

export async function setupWebMusicHandler(
    client: CustomClient,
): Promise<void> {
    if (webMusicClient === client) return
    webMusicClient = client
    try {
        await musicControlService.connect()

        await musicControlService.subscribeToCommands(
            async (cmd: MusicCommand) => onWebMusicCommand(client, cmd),
        )

        // Settings saved on the dashboard (another process): drop the cached
        // guild language so the next reply uses the new one.
        await musicControlService.subscribeToGuildSettingsChanged(
            invalidateGuildLanguage,
        )

        client.player.events.on(
            'playerStart',
            async (q: { guild: { id: string } }) => {
                const state = await buildQueueState(client, q.guild.id)
                await musicControlService.publishState(state)
            },
        )

        client.player.events.on(
            'playerFinish',
            async (q: { guild: { id: string } }) => {
                setTimeout(() => {
                    void (async () => {
                        const state = await buildQueueState(client, q.guild.id)
                        await musicControlService.publishState(state)
                    })().catch((error) => {
                        errorLog({
                            message:
                                'Error publishing queue state after playerFinish:',
                            error,
                        })
                    })
                }, 500)
            },
        )

        client.player.events.on(
            'audioTracksAdd',
            async (q: { guild: { id: string } }) => {
                const state = await buildQueueState(client, q.guild.id)
                await musicControlService.publishState(state)
            },
        )

        // The queue is gone (stop, leave, idle disconnect, kicked from the
        // call). Nothing else publishes then, and the periodic publish below
        // skips empty queues, so the panel kept showing the last track as
        // playing until the 5 min Redis TTL ran out. Skip guilds this process
        // handed to the standby: its state is the live one.
        const publishStopped = async (q: { guild: { id: string } }) => {
            const guildId = q.guild.id
            if (!ownsGuild(guildId)) return
            try {
                await musicControlService.publishState(emptyQueueState(guildId))
            } catch (error) {
                errorLog({
                    message: 'Error publishing stopped queue state:',
                    error,
                })
            }
        }
        client.player.events.on('queueDelete', publishStopped)
        client.player.events.on('disconnect', publishStopped)

        // Periodically publish state for all active queues to keep SSE clients in sync.
        // Clear any prior handle first — a second setup() call (e.g. reconnect) would
        // otherwise orphan the previous interval and double-publish forever.
        if (webMusicPublishInterval) {
            clearInterval(webMusicPublishInterval)
        }
        webMusicPublishInterval = setInterval(async () => {
            let currentGuildId: string | undefined
            try {
                for (const queue of client.player.nodes.cache.values()) {
                    if (!queue) continue
                    currentGuildId = queue.guild.id
                    const state = await buildQueueState(client, queue.guild.id)
                    // Only publish if queue is active (playing or has tracks)
                    if (state.isPlaying || state.tracks.length > 0) {
                        await musicControlService.publishState(state)
                    }
                }
            } catch (error) {
                if (publishWarnThrottle.shouldWarn(currentGuildId)) {
                    warnLog({
                        message: 'Error during periodic state publish',
                        data: {
                            guildId: currentGuildId,
                            error:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        },
                    })
                }
            }
        }, 30000)

        infoLog({ message: 'Web music handler initialized' })
    } catch (error) {
        errorLog({ message: 'Failed to setup web music handler:', error })
    }
}

export function stopWebMusicHandler(): void {
    webMusicClient = null
    if (webMusicPublishInterval) {
        clearInterval(webMusicPublishInterval)
        webMusicPublishInterval = null
    }
    publishWarnThrottle.clear()
}
