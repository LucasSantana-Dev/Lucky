import type { Track } from 'discord-player'
import type { RecommendationBasis } from './recommendationBasis'
import { serializeBasis } from './recommendationBasis'
import { recordRecommendationPick } from '../recommendationTelemetry'
import {
    buildWhyPlayed,
    type WhyPlayed,
    type WhyPlayedContext,
} from './whyPlayed'

/** The given fields that are set, so an undefined one never overwrites. */
function definedFields(
    fields: Record<string, unknown>,
): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(fields).filter(([, value]) => value !== undefined),
    )
}

/**
 * Mark a track as autoplay-generated with optional metadata.
 * Handles both mutable and sealed discord-player metadata objects.
 * Also attaches the recommendation source for per-source acceptance rate
 * lookups and the readable reason it played.
 */
export function markAsAutoplayTrack(
    track: Track,
    recommendationReason: string,
    requestedById?: string,
    recommendationSource?: string,
    recommendationWhy?: WhyPlayed,
): void {
    const descriptor = Object.getOwnPropertyDescriptor(track, 'metadata')
    const existingMetadata =
        (track as unknown as { metadata?: Record<string, unknown> }).metadata ??
        {}
    const existingRequestedById =
        typeof existingMetadata.requestedById === 'string'
            ? existingMetadata.requestedById
            : undefined
    const marks = {
        isAutoplay: true,
        recommendationReason,
        ...definedFields({ recommendationSource, recommendationWhy }),
    }

    if (descriptor?.configurable === false) {
        // discord-player seals metadata as a non-configurable property on some
        // track objects — Object.defineProperty would throw `Cannot redefine`.
        // Mutate the object the getter/value returns directly (stable reference).
        if (
            typeof existingMetadata === 'object' &&
            !Object.isFrozen(existingMetadata)
        ) {
            Object.assign(
                existingMetadata,
                marks,
                definedFields({ requestedById }),
            )
        }
        return
    }

    Object.defineProperty(track, 'metadata', {
        value: {
            ...existingMetadata,
            ...marks,
            requestedById: requestedById ?? existingRequestedById,
        },
        writable: true,
        configurable: true,
        enumerable: true,
    })
}

/**
 * Mark a track as autoplay-generated AND record the pick to the recommendation telemetry database.
 * Combines the metadata mutation with non-blocking telemetry write in a single call.
 *
 * Both operations are non-throwing: the metadata mutation is synchronous and safe;
 * recordRecommendationPick swallows DB errors internally.
 *
 * @param track - The discord-player Track object to mark
 * @param basis - The RecommendationBasis (source + signals) for this pick
 * @param guildId - The guild where the track is being queued
 * @param discordUserId - Optional: the Discord user who initiated the replenish
 * @param mode - Optional: the active autoplay mode (similar | discover | popular)
 * @param whyContext - Optional: what the readable "why it played" line names
 */
export async function markAndRecordAutoplayTrack(
    track: Track,
    basis: RecommendationBasis,
    guildId: string,
    discordUserId?: string,
    mode?: 'similar' | 'discover' | 'popular',
    whyContext?: WhyPlayedContext,
): Promise<void> {
    // Mark the track synchronously with serialized reason and source
    const serializedReason = serializeBasis(basis)
    markAsAutoplayTrack(
        track,
        serializedReason,
        discordUserId,
        basis.source,
        buildWhyPlayed(basis, track.author, whyContext),
    )

    // Fire telemetry asynchronously (non-blocking)
    // recordRecommendationPick is non-throwing, so we don't need try/catch
    await recordRecommendationPick({
        guildId,
        discordUserId,
        trackId: track.id || track.url,
        title: track.title ?? '',
        author: track.author ?? '',
        url: track.url,
        thumbnail: undefined,
        basis,
        mode,
    })
}
