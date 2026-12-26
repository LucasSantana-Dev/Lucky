import { copyRequest } from '../../services/musicManagement/playRequestEvidence'
import { QueryType, type GuildQueue, type Track } from 'discord-player'
import type { User } from 'discord.js'
import { debugLog, warnLog } from '@lucky/shared/utils'
import {
    analyzeYouTubeError,
    logYouTubeError,
} from '../../services/musicManagement/youtubeErrorHandler'
import { discardReplacement, expectReplacement } from './replacementHealth'
import type { QueueMetadata } from '../../types/QueueMetadata'
import { isSameTrack } from './errorClassification'
import { notifyChannelStreamFailed } from './streamFailureNotifier'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { settlePlayStartWatch } from './playStartWatch'
import { isAttachmentTrack } from './attachmentExtractorId'
import { TEXT_SEARCH_BLOCKED_EXTRACTORS } from '../../functions/music/commands/play/handlers/resolveProvider'

function describeYouTubeParserErrorType(
    youtubeErrorInfo: ReturnType<typeof analyzeYouTubeError>,
): string {
    if (youtubeErrorInfo.isCompositeVideoError)
        return 'CompositeVideoPrimaryInfo'
    if (youtubeErrorInfo.isHypePointsError) return 'HypePointsFactoid'
    if (youtubeErrorInfo.isTypeMismatchError) return 'TypeMismatch'
    return 'Parser'
}

export function handleYouTubeParserError(
    queue: GuildQueue,
    error: Error,
    youtubeErrorInfo: ReturnType<typeof analyzeYouTubeError>,
): void {
    const requestedBy: User | undefined =
        queue.currentTrack?.requestedBy ??
        (queue.metadata as QueueMetadata | undefined)?.requestedBy ??
        undefined
    logYouTubeError(
        error,
        `player error in ${queue.guild.name}`,
        requestedBy?.id ?? 'unknown',
    )

    debugLog({
        message: 'YouTube parser error detected, current track skipped',
        data: {
            errorType: describeYouTubeParserErrorType(youtubeErrorInfo),
        },
    })

    // discord-player has already moved past the track (see
    // recoverFromStreamExtractionError), and no replacement follows: a
    // watching /play must not wait for one.
    settlePlayStartWatch(queue.guild.id, queue.currentTrack, 'gave_up')
}

// Tracks this module queued as a replacement. A replacement streams through
// the same bridge that just failed, so when YouTube is blocked it fails too,
// and recovering it again searched the next version of the song, forever:
// 22 exhausted plays in 2 min, alternating between the same two videos,
// until the bot left the channel (2026-10-21T19:30Z, LUCKY-7V). One hop per
// failed track.
const replacements = new WeakSet<object>()

/**
 * Runs after discord-player failed to stream `currentTrack`. By then it has
 * already moved on: GuildQueuePlayerNode #throw emits playerError and then
 * starts the next queued track itself, or ends the queue when none is left. So
 * nothing here skips; a skip would end the track that just started.
 */
export async function recoverFromStreamExtractionError(
    queue: GuildQueue,
    currentTrack: NonNullable<GuildQueue['currentTrack']>,
): Promise<Track | null> {
    debugLog({
        message: `Problematic URL: ${currentTrack.url}`,
    })

    // A /play waiting on this track owns the user-facing failure message:
    // tell it instead of the channel so the user sees exactly one.
    const giveUp = async (): Promise<void> => {
        const watched = settlePlayStartWatch(
            queue.guild.id,
            currentTrack,
            'gave_up',
        )
        if (!watched) {
            await notifyChannelStreamFailed(queue, currentTrack.title)
        }
    }

    // A direct link's title is its file name: a search on it would play some
    // other song.
    if (isAttachmentTrack(currentTrack)) {
        warnLog({
            message:
                'Attachment stream failed, not searching for a replacement',
            data: { title: currentTrack.title, guildId: queue.guild.id },
        })
        await giveUp()
        return null
    }

    const requestedByUser: User | undefined =
        currentTrack.requestedBy ??
        (queue.metadata as QueueMetadata | undefined)?.requestedBy ??
        undefined
    if (!requestedByUser) {
        warnLog({
            message: 'Stream failed, skipping — no requestedBy to search with',
            data: { title: currentTrack.title, guildId: queue.guild.id },
        })
        await giveUp()
        return null
    }

    if (replacements.has(currentTrack)) {
        warnLog({
            message:
                'Stream failed on a recovery replacement, not recovering again',
            data: { title: currentTrack.title, guildId: queue.guild.id },
        })
        await giveUp()
        return null
    }

    if (!currentTrack.title) {
        warnLog({
            message: 'Stream failed, track has no title — skipping recovery',
            data: { guildId: queue.guild.id },
        })
        await giveUp()
        return null
    }

    // HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-positioning.md
    // point 3): no extractor is registered to serve YOUTUBE_SEARCH, so the
    // search below would only throw. Skip straight to the failure path.
    if (!isHostedYoutubeEnabled()) {
        warnLog({
            message:
                'Stream failed, YouTube recovery disabled (HOSTED_YOUTUBE_ENABLED=false), skipping',
            data: { title: currentTrack.title, guildId: queue.guild.id },
        })
        await giveUp()
        return null
    }

    let timeoutHandle: NodeJS.Timeout | undefined
    const searchTimeout = new Promise<null>((resolve) => {
        timeoutHandle = setTimeout(() => resolve(null), 10_000)
        timeoutHandle.unref()
    })
    try {
        const searchResult = await Promise.race([
            queue.player.search(currentTrack.title, {
                requestedBy: requestedByUser,
                searchEngine: QueryType.YOUTUBE_SEARCH,
                // Without this SpotifyExtractor claims the title and recovery
                // dies with Spotify. See TEXT_SEARCH_BLOCKED_EXTRACTORS.
                blockExtractors: TEXT_SEARCH_BLOCKED_EXTRACTORS,
            }),
            searchTimeout,
        ])

        if (!searchResult || searchResult.tracks.length === 0) {
            warnLog({
                message:
                    'Stream failed, YouTube recovery found nothing — skipping',
                data: { title: currentTrack.title, guildId: queue.guild.id },
            })
            await giveUp()
            return null
        }

        const alternativeTrack = searchResult.tracks.find(
            (track) => !isSameTrack(currentTrack, track),
        )

        if (alternativeTrack) {
            copyRequest(currentTrack, alternativeTrack)
            replacements.add(alternativeTrack)
            // Something is playing or starting: the replacement goes next.
            // The queue ended: start it, nothing else will.
            const queued = Boolean(queue.currentTrack)
            expectReplacement(queue, alternativeTrack)
            try {
                if (queued) {
                    queue.insertTrack(alternativeTrack, 0)
                } else {
                    await queue.node.play(alternativeTrack)
                }
            } catch (error) {
                discardReplacement(queue, alternativeTrack)
                throw error
            }
            // The historical recovery_wait outcome means handoff, not playerStart.
            settlePlayStartWatch(queue.guild.id, currentTrack, 'recovered')
            debugLog({
                message: queued
                    ? 'Stream recovery queued a replacement'
                    : 'Stream recovery requested replacement playback',
            })
            return alternativeTrack
        } else {
            const allSameTrack = searchResult.tracks.some((track) =>
                isSameTrack(currentTrack, track),
            )
            warnLog({
                message: allSameTrack
                    ? 'Stream failed, YouTube returned same track alternative — skipping instead of reinsert'
                    : 'Stream failed, all YouTube alternatives already in queue — skipping',
                data: { title: currentTrack.title, guildId: queue.guild.id },
            })
            await giveUp()
            return null
        }
    } finally {
        if (timeoutHandle !== undefined) {
            clearTimeout(timeoutHandle)
        }
    }
}
