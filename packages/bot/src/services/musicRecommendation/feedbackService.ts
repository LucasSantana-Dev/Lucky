import { errorLog, getPrismaClient, telemetryLog } from '@lucky/shared/utils'
import { parseIntEnv } from '@lucky/shared/utils/env'
import { assertDefined } from '@lucky/shared/utils/guards'
import {
    artistKeyVariants,
    lookupArtistKey,
    normalizeArtistKey,
    staleLegacyKeys,
} from '@lucky/shared/utils/artistKey'
import { cleanAuthor } from '../../utils/music/searchQueryCleaner'
import { normalizeTrackKey } from '../../utils/music/trackNormalization'
// The scorer keys candidates with this variant; implicit keys must match it.
import { normalizeTrackKey as normalizeScoringTrackKey } from './autoplay/scoringUtils'
import { createMemberBatcher } from './memberBatch'

// A rejection dislikes the artist at half the track's weight, summed per
// artist and capped like vote-derived artist weights.
const IMPLICIT_ARTIST_DISLIKE_SHARE = 0.5
const IMPLICIT_ARTIST_DISLIKE_CAP = 2
// Artists read per member and preference type (newest first).
const ARTIST_PREFERENCES_PER_MEMBER = 5000

export type RecommendationFeedback = 'like' | 'dislike'
export type ArtistFeedback = 'prefer' | 'block'

function decayWeight(updatedAt: number, now = Date.now()): number {
    const daysSince = (now - updatedAt) / 86_400_000
    return Math.max(0.15, 1.0 - (daysSince / 30) * 0.85)
}

type ImplicitFeedbackEntry = {
    type: 'implicit_dislike' | 'implicit_like'
    updatedAt: number
}

type ImplicitFeedbackMap = Record<string, ImplicitFeedbackEntry>

export class RecommendationFeedbackService {
    // In-memory cache for implicit feedback (behavioral signals).
    // REVISIT: multi-instance deployments will lose entries on restart.
    // Consider moving to Postgres if signal persistence becomes critical.
    private implicitFeedbackCache = new Map<string, ImplicitFeedbackMap>()
    private implicitCacheTTL = 14 * 24 * 60 * 60 * 1000 // 14 days in ms

    // Guild-scoped implicit dislike cache for autoplay tracks.
    // Maps guildId -> (trackKey -> updatedAt timestamp).
    // Ensures skip signals reach the scorer even when requestedBy is undefined.
    private guildImplicitDislikeCache = new Map<string, Map<string, number>>()
    // Implicit artist dislikes from rejected autoplay picks, per guild. Memory
    // only, like the track-level implicit caches: a restart forgets them.
    private guildImplicitArtistDislikeCache = new Map<
        string,
        Map<string, { weight: number; updatedAt: number }>
    >()

    constructor(private readonly ttlDays = 30) {}

    /**
     * The key autoplay scoring looks feedback up by (#2684): writers must use
     * the scorer's own normalization or the vote never reaches it.
     */
    buildTrackKey(title: string, author: string): string {
        return normalizeTrackKey(title, author)
    }

    /**
     * Stores one vote; resolves false (logged) when the write fails.
     *
     * UserTrackFeedback.discordUserId is a FK to User.discordId, but User rows
     * only exist for dashboard (OAuth) logins. The vote therefore first
     * ensures the voter's row (create-only: `update: {}` keeps a dashboard
     * user's stored name and avatar), in the same transaction as the upsert.
     */
    async setFeedback(
        guildId: string,
        userId: string,
        username: string,
        trackKey: string,
        feedback: RecommendationFeedback,
        now = Date.now(),
    ): Promise<boolean> {
        try {
            const db = getPrismaClient()
            const expiresAt = new Date(now + this.ttlDays * 24 * 60 * 60 * 1000)
            const updatedAt = new Date(now)

            await db.$transaction([
                db.user.upsert({
                    where: { discordId: userId },
                    update: {},
                    create: { discordId: userId, username },
                }),
                db.userTrackFeedback.upsert({
                    where: {
                        discordUserId_guildId_trackKey: {
                            discordUserId: userId,
                            guildId,
                            trackKey,
                        },
                    },
                    update: {
                        feedback,
                        updatedAt,
                        expiresAt,
                    },
                    create: {
                        discordUserId: userId,
                        guildId,
                        trackKey,
                        feedback,
                        updatedAt,
                        expiresAt,
                    },
                }),
            ])
        } catch (error) {
            errorLog({
                message: 'Failed to store recommendation feedback',
                error,
                data: { guildId },
            })
            return false
        }
        // Outside the try: only the write decides whether the vote was saved.
        // Activation telemetry (#2471): explicit thumbs usage, no userId.
        telemetryLog('track_feedback', { guildId, kind: feedback })
        return true
    }

    /**
     * The voter's live vote on one track, or null (none, expired, or the read
     * failed). Lets the dashboard show which thumb is already on.
     */
    async getFeedback(
        guildId: string,
        userId: string,
        trackKey: string,
        now = Date.now(),
    ): Promise<RecommendationFeedback | null> {
        try {
            const row = await getPrismaClient().userTrackFeedback.findUnique({
                where: {
                    discordUserId_guildId_trackKey: {
                        discordUserId: userId,
                        guildId,
                        trackKey,
                    },
                },
                select: { feedback: true, expiresAt: true },
            })
            if (!row || row.expiresAt.getTime() <= now) return null
            return row.feedback === 'like' || row.feedback === 'dislike'
                ? row.feedback
                : null
        } catch (error) {
            errorLog({
                message: 'Failed to read recommendation feedback',
                error,
                data: { guildId },
            })
            return null
        }
    }

    /** Takes back one vote; resolves false (logged) when the delete fails. */
    async clearTrackFeedback(
        guildId: string,
        userId: string,
        trackKey: string,
    ): Promise<boolean> {
        try {
            await getPrismaClient().userTrackFeedback.deleteMany({
                where: { discordUserId: userId, guildId, trackKey },
            })
            return true
        } catch (error) {
            errorLog({
                message: 'Failed to clear track recommendation feedback',
                error,
                data: { guildId, userId, trackKey },
            })
            return false
        }
    }

    async clearFeedback(userId: string): Promise<void> {
        try {
            const db = getPrismaClient()
            await db.userTrackFeedback.deleteMany({
                where: { discordUserId: userId },
            })
        } catch (error) {
            errorLog({
                message: 'Failed to clear recommendation feedback',
                error,
                data: { userId },
            })
        }
    }

    private async getTrackKeysByFeedback(
        guildId: string,
        userId: string | undefined,
        type: RecommendationFeedback,
        now = Date.now(),
    ): Promise<Set<string>> {
        if (!userId) return new Set<string>()

        try {
            const db = getPrismaClient()
            const nowDate = new Date(now)

            // Lazy prune: delete expired entries opportunistically on read
            await db.userTrackFeedback.deleteMany({
                where: {
                    discordUserId: userId,
                    guildId,
                    expiresAt: { lte: nowDate },
                },
            })

            // Fetch non-expired feedback of the requested type
            const entries = await db.userTrackFeedback.findMany({
                where: {
                    discordUserId: userId,
                    guildId,
                    feedback: type,
                    expiresAt: { gt: nowDate },
                },
                select: { trackKey: true },
            })

            return new Set(entries.map((e) => e.trackKey))
        } catch (error) {
            errorLog({
                message: 'Failed to load feedback track keys',
                error,
                data: { guildId, userId, type },
            })
            return new Set<string>()
        }
    }

    async getDislikedTrackKeys(
        guildId: string,
        userId: string | undefined,
        now = Date.now(),
    ): Promise<Set<string>> {
        return this.getTrackKeysByFeedback(guildId, userId, 'dislike', now)
    }

    async getLikedTrackKeys(
        guildId: string,
        userId: string | undefined,
        now = Date.now(),
    ): Promise<Set<string>> {
        return this.getTrackKeysByFeedback(guildId, userId, 'like', now)
    }

    private async getTrackWeightsByFeedback(
        guildId: string,
        userId: string,
        type: RecommendationFeedback,
        now: number,
    ): Promise<Map<string, number>> {
        try {
            const rows = await this.loadTrackFeedbackBatch({
                guildId,
                userId,
                now,
            })
            const weights = new Map<string, number>()
            for (const entry of rows) {
                if (entry.discordUserId !== userId || entry.feedback !== type)
                    continue
                weights.set(
                    entry.trackKey,
                    decayWeight(entry.updatedAt.getTime()),
                )
            }
            return weights
        } catch (error) {
            errorLog({
                message: 'Failed to load feedback track weights',
                error,
                data: { guildId, userId, type },
            })
            return new Map<string, number>()
        }
    }

    // Likes and dislikes of every member asked for in the same tick come
    // from one prune and one read (was 2 queries per member and type).
    private readonly loadTrackFeedbackBatch = createMemberBatcher<
        { guildId: string; userId: string; now: number },
        {
            discordUserId: string
            trackKey: string
            feedback: string
            updatedAt: Date
        }[],
        {
            discordUserId: string
            trackKey: string
            feedback: string
            updatedAt: Date
        }[]
    >({
        keyOf: (request) => request.guildId,
        load: async (requests) => {
            const db = getPrismaClient()
            const { guildId, now } = requests[0]
            const userIds = [...new Set(requests.map((r) => r.userId))]
            const nowDate = new Date(now)
            // Lazy prune: delete expired entries opportunistically on read
            await db.userTrackFeedback.deleteMany({
                where: {
                    discordUserId: { in: userIds },
                    guildId,
                    expiresAt: { lte: nowDate },
                },
            })
            return db.userTrackFeedback.findMany({
                where: {
                    discordUserId: { in: userIds },
                    guildId,
                    expiresAt: { gt: nowDate },
                },
                select: {
                    discordUserId: true,
                    trackKey: true,
                    feedback: true,
                    updatedAt: true,
                },
            })
        },
        pick: (rows) => rows,
    })

    async getLikedTrackWeights(
        guildId: string,
        userId: string,
        now = Date.now(),
    ): Promise<Map<string, number>> {
        if (!userId) return new Map<string, number>()
        return this.getTrackWeightsByFeedback(guildId, userId, 'like', now)
    }

    async getDislikedTrackWeights(
        guildId: string,
        userId: string,
        now = Date.now(),
    ): Promise<Map<string, number>> {
        if (!userId) return new Map<string, number>()
        return this.getTrackWeightsByFeedback(guildId, userId, 'dislike', now)
    }

    async getFeedbackCounts(
        userId: string | undefined,
        now = Date.now(),
    ): Promise<{ liked: number; disliked: number }> {
        if (!userId) return { liked: 0, disliked: 0 }

        try {
            const db = getPrismaClient()
            const nowDate = new Date(now)

            // Lazy prune: delete expired entries opportunistically on read
            await db.userTrackFeedback.deleteMany({
                where: {
                    discordUserId: userId,
                    expiresAt: { lte: nowDate },
                },
            })

            const [liked, disliked] = await Promise.all([
                db.userTrackFeedback.count({
                    where: {
                        discordUserId: userId,
                        feedback: 'like',
                        expiresAt: { gt: nowDate },
                    },
                }),
                db.userTrackFeedback.count({
                    where: {
                        discordUserId: userId,
                        feedback: 'dislike',
                        expiresAt: { gt: nowDate },
                    },
                }),
            ])

            return { liked, disliked }
        } catch (error) {
            errorLog({
                message: 'Failed to load feedback counts',
                error,
                data: { userId },
            })
            return { liked: 0, disliked: 0 }
        }
    }

    // Legacy (pre-Unicode) keys stored for this same artist, checked against
    // each row's own artistName so a different artist is never matched.
    private async findStaleLegacyKeys(
        guildId: string,
        userId: string,
        artistKey: string,
        legacyKeys: string[],
    ): Promise<string[]> {
        if (legacyKeys.length === 0) return []
        const rows = await getPrismaClient().userArtistPreference.findMany({
            where: {
                discordUserId: userId,
                guildId,
                artistKey: { in: legacyKeys },
            },
            select: { artistKey: true, artistName: true },
        })
        return staleLegacyKeys(rows, artistKey, (name) =>
            normalizeArtistKey(cleanAuthor(name)),
        )
    }

    private async getArtistPreferencesByType(
        guildId: string,
        userId: string | undefined,
        preference: ArtistFeedback,
    ): Promise<Set<string>> {
        if (!userId) return new Set<string>()

        try {
            const prefs = await this.loadArtistPreferenceBatch({
                guildId,
                userId,
            })
            // The cap is per member and type, as when each had its own
            // query: one member's long list cannot push out another's blocks.
            return new Set(
                prefs
                    .filter(
                        (p) =>
                            p.discordUserId === userId &&
                            p.preference === preference,
                    )
                    .slice(0, ARTIST_PREFERENCES_PER_MEMBER)
                    .map((p) => lookupArtistKey(p, cleanAuthor)),
            )
        } catch (error) {
            errorLog({
                message: `Failed to load ${preference} artist keys`,
                error,
                data: { guildId, userId },
            })
            return new Set<string>()
        }
    }

    // Preferred and blocked artists of every member asked for in the same
    // tick come from one read (was 2 queries per member, uncapped).
    private readonly loadArtistPreferenceBatch = createMemberBatcher<
        { guildId: string; userId: string },
        {
            discordUserId: string
            artistKey: string
            artistName: string
            preference: string
        }[],
        {
            discordUserId: string
            artistKey: string
            artistName: string
            preference: string
        }[]
    >({
        keyOf: (request) => request.guildId,
        load: async (requests) => {
            const db = getPrismaClient()
            const userIds = [...new Set(requests.map((r) => r.userId))]
            return db.userArtistPreference.findMany({
                where: {
                    discordUserId: { in: userIds },
                    guildId: requests[0].guildId,
                },
                select: {
                    discordUserId: true,
                    artistKey: true,
                    artistName: true,
                    preference: true,
                },
                orderBy: { updatedAt: 'desc' },
            })
        },
        pick: (rows) => rows,
    })

    async setArtistFeedback(
        guildId: string,
        userId: string,
        artistName: string,
        feedback: ArtistFeedback,
    ): Promise<boolean> {
        try {
            const [artistKey, ...legacyKeys] = artistKeyVariants(
                cleanAuthor(artistName),
            )
            if (!artistKey) return false

            const db = getPrismaClient()
            const stale = await this.findStaleLegacyKeys(
                guildId,
                userId,
                artistKey,
                legacyKeys,
            )

            // Replace a pre-Unicode row for the same artist in the same
            // transaction, so a stale block cannot outlive a newer prefer and
            // a failed upsert keeps the old row.
            const cleanup =
                stale.length > 0
                    ? [
                          db.userArtistPreference.deleteMany({
                              where: {
                                  discordUserId: userId,
                                  guildId,
                                  artistKey: { in: stale },
                              },
                          }),
                      ]
                    : []

            // Upsert into userArtistPreference (unified Postgres store)
            const upsert = db.userArtistPreference.upsert({
                where: {
                    discordUserId_guildId_artistKey: {
                        discordUserId: userId,
                        guildId,
                        artistKey,
                    },
                },
                update: { preference: feedback },
                create: {
                    discordUserId: userId,
                    guildId,
                    artistKey,
                    artistName,
                    preference: feedback,
                },
            })
            await db.$transaction([...cleanup, upsert])
            return true
        } catch (error) {
            errorLog({
                message: 'Failed to store artist feedback',
                error,
                data: { guildId },
            })
            return false
        }
    }

    async removeArtistFeedback(
        guildId: string,
        userId: string,
        artistName: string,
    ): Promise<void> {
        try {
            const [artistKey, ...legacyKeys] = artistKeyVariants(
                cleanAuthor(artistName),
            )
            if (!artistKey) return

            const stale = await this.findStaleLegacyKeys(
                guildId,
                userId,
                artistKey,
                legacyKeys,
            )
            await getPrismaClient().userArtistPreference.deleteMany({
                where: {
                    discordUserId: userId,
                    guildId,
                    artistKey: { in: [artistKey, ...stale] },
                },
            })
        } catch (error) {
            errorLog({
                message: 'Failed to remove artist feedback',
                error,
                data: { guildId },
            })
        }
    }

    async getPreferredArtistKeys(
        guildId: string,
        userId: string | undefined,
    ): Promise<Set<string>> {
        return this.getArtistPreferencesByType(guildId, userId, 'prefer')
    }

    /**
     * Display names of the artists these people saved as preferred in this
     * server, for autoplay to search (the keys lose spacing and case). One
     * query for the whole call.
     */
    async getPreferredArtistNames(
        guildId: string,
        userIds: readonly string[],
    ): Promise<string[]> {
        const ids = userIds.filter(Boolean)
        if (ids.length === 0) return []
        try {
            const db = getPrismaClient()
            const rows = await db.userArtistPreference.findMany({
                where: {
                    guildId,
                    discordUserId: { in: [...ids] },
                    preference: 'prefer',
                },
                select: { artistName: true },
                orderBy: { updatedAt: 'desc' },
                take: 200,
            })
            return rows.map((r) => r.artistName).filter(Boolean)
        } catch (error) {
            errorLog({
                message: 'Failed to load preferred artist names',
                error,
                data: { guildId, members: ids.length },
            })
            return []
        }
    }

    async getBlockedArtistKeys(
        guildId: string,
        userId: string | undefined,
    ): Promise<Set<string>> {
        return this.getArtistPreferencesByType(guildId, userId, 'block')
    }

    async getArtistFeedbackSummary(
        guildId: string,
        userId: string | undefined,
    ): Promise<{ preferred: string[]; blocked: string[] }> {
        if (!userId) return { preferred: [], blocked: [] }

        try {
            const db = getPrismaClient()
            const prefs = await db.userArtistPreference.findMany({
                where: { discordUserId: userId, guildId },
                select: { artistKey: true, preference: true },
            })

            const preferred: string[] = []
            const blocked: string[] = []

            for (const pref of prefs) {
                if (pref.preference === 'prefer') preferred.push(pref.artistKey)
                else if (pref.preference === 'block')
                    blocked.push(pref.artistKey)
            }

            return { preferred, blocked }
        } catch (error) {
            errorLog({
                message: 'Failed to load artist feedback summary',
                error,
                data: { guildId, userId },
            })
            return { preferred: [], blocked: [] }
        }
    }

    private getImplicitFeedbackForUser(userId: string): ImplicitFeedbackMap {
        // Get existing map without initializing (to prevent unbounded growth on reads)
        return this.implicitFeedbackCache.get(userId) ?? {}
    }

    private initializeImplicitFeedbackForUser(
        userId: string,
    ): ImplicitFeedbackMap {
        // Initialize empty map for this user if not present (write-only path)
        if (!this.implicitFeedbackCache.has(userId)) {
            this.implicitFeedbackCache.set(userId, {})
        }
        return assertDefined(
            this.implicitFeedbackCache.get(userId),
            'Map entry present after .has() and .set() guards',
        )
    }

    async recordImplicitFeedback(
        userId: string,
        trackKey: string,
        type: 'implicit_dislike' | 'implicit_like',
    ): Promise<void> {
        try {
            const map = this.initializeImplicitFeedbackForUser(userId)
            const now = Date.now()

            map[trackKey] = { type, updatedAt: now }

            // Cap implicit feedback at 200 most recent entries per user
            const entries = Object.entries(map).sort(
                (a, b) => a[1].updatedAt - b[1].updatedAt,
            )

            if (entries.length > 200) {
                // Keep only the last 200 (most recent)
                const trimmed: ImplicitFeedbackMap = {}
                for (const [key, entry] of entries.slice(-200)) {
                    trimmed[key] = entry
                }
                this.implicitFeedbackCache.set(userId, trimmed)
            }
        } catch (error) {
            errorLog({
                message: 'Failed to record implicit feedback',
                error,
                data: { userId, trackKey, type },
            })
        }
    }

    private async getImplicitKeysByType(
        userId: string,
        type: 'implicit_dislike' | 'implicit_like',
    ): Promise<Set<string>> {
        const map = this.getImplicitFeedbackForUser(userId)
        const now = Date.now()

        // Prune expired entries from cache (delete-on-read)
        for (const [trackKey, entry] of Object.entries(map)) {
            const age = now - entry.updatedAt
            if (age >= this.implicitCacheTTL) {
                delete map[trackKey]
            }
        }

        // Update cache if entries were deleted
        if (Object.keys(map).length > 0) {
            this.implicitFeedbackCache.set(userId, map)
        } else {
            this.implicitFeedbackCache.delete(userId)
        }

        return new Set(
            Object.entries(map)
                .filter(([, entry]) => entry.type === type)
                .map(([trackKey]) => trackKey),
        )
    }

    async getImplicitDislikeKeys(userId: string): Promise<Set<string>> {
        return this.getImplicitKeysByType(userId, 'implicit_dislike')
    }

    async getImplicitLikeKeys(userId: string): Promise<Set<string>> {
        return this.getImplicitKeysByType(userId, 'implicit_like')
    }

    recordGuildImplicitDislike(
        guildId: string,
        trackKey: string,
        now = Date.now(),
    ): void {
        if (!guildId || !trackKey) return

        let cache = this.guildImplicitDislikeCache.get(guildId)
        if (!cache) {
            cache = new Map()
            this.guildImplicitDislikeCache.set(guildId, cache)
        }

        cache.set(trackKey, now)

        // Cap at 200 most recent entries per guild (same as user-level cap)
        if (cache.size > 200) {
            const oldest = [...cache.entries()].sort(
                (a, b) => a[1] - b[1],
            )[0][0]
            cache.delete(oldest)
        }
    }

    getGuildImplicitDislikeKeys(
        guildId: string,
        now = Date.now(),
    ): Set<string> {
        const cache = this.guildImplicitDislikeCache.get(guildId)
        if (!cache) return new Set()

        const result = new Set<string>()
        for (const [key, updatedAt] of cache) {
            if (now - updatedAt < this.implicitCacheTTL) {
                result.add(key)
            } else {
                cache.delete(key) // lazy prune
            }
        }

        if (cache.size === 0) this.guildImplicitDislikeCache.delete(guildId)

        return result
    }

    /**
     * A listener rejected an autoplay pick (skip, or an early stop). The track
     * becomes an implicit dislike for the guild and every listener; its artist
     * gets half of `strength` as an implicit dislike weight, so the next refill
     * steers away from the artist, not only from a track it already excludes.
     */
    recordAutoplayRejection(
        guildId: string,
        userIds: string[],
        track: { title?: string; author?: string },
        strength = 1,
        now = Date.now(),
    ): void {
        const trackKey = normalizeScoringTrackKey(track.title, track.author)
        for (const userId of userIds) {
            void this.recordImplicitFeedback(
                userId,
                trackKey,
                'implicit_dislike',
            )
        }
        this.recordGuildImplicitDislike(guildId, trackKey, now)

        const artist = trackKey.split('::')[1]
        if (!guildId || !artist) return
        let cache = this.guildImplicitArtistDislikeCache.get(guildId)
        if (!cache) {
            cache = new Map()
            this.guildImplicitArtistDislikeCache.set(guildId, cache)
        }
        const previous = cache.get(artist)
        const live =
            previous && now - previous.updatedAt < this.implicitCacheTTL
                ? // Fold in the decay earned so far: only the newest rejection's
                  // timestamp is stored, so older ones must not regain full weight.
                  previous.weight * decayWeight(previous.updatedAt, now)
                : 0
        cache.set(artist, {
            weight: Math.min(
                IMPLICIT_ARTIST_DISLIKE_CAP,
                live + IMPLICIT_ARTIST_DISLIKE_SHARE * strength,
            ),
            updatedAt: now,
        })
        if (cache.size > 200) {
            const oldest = [...cache.entries()].sort(
                (a, b) => a[1].updatedAt - b[1].updatedAt,
            )[0][0]
            cache.delete(oldest)
        }
    }

    getGuildImplicitArtistDislikeWeights(
        guildId: string,
        now = Date.now(),
    ): Map<string, number> {
        const cache = this.guildImplicitArtistDislikeCache.get(guildId)
        const result = new Map<string, number>()
        if (!cache) return result
        for (const [artist, entry] of cache) {
            if (now - entry.updatedAt < this.implicitCacheTTL) {
                result.set(
                    artist,
                    entry.weight * decayWeight(entry.updatedAt, now),
                )
            } else {
                cache.delete(artist)
            }
        }
        if (cache.size === 0)
            this.guildImplicitArtistDislikeCache.delete(guildId)
        return result
    }
}

export const recommendationFeedbackService = new RecommendationFeedbackService(
    parseIntEnv('AUTOPLAY_FEEDBACK_TTL_DAYS', 30),
)
