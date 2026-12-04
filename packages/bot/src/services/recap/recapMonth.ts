import type { Guild } from 'discord.js'
import { EmbedBuilder } from '@discordjs/builders'
import type { TFunction } from 'i18next'
import {
    getRecapCardTracks,
    getRecapHighlights,
    getWeeklyRecap,
    type RecapCardTrack,
    type RecapPayload,
} from '@lucky/shared/services'
import { getPrismaClient, warnLog } from '@lucky/shared/utils'
import { COLOR } from '@lucky/shared/constants'
import { cardHours } from '@lucky/shared/services/render/cardHours'
import { RECAP_WEEK_MS } from '@lucky/shared/services/recapTiming'
import { recapIdentity } from './recapIdentity'
import { normalizeTrackKey } from '../../utils/music/trackNormalization'
import { fetchCovers, sanitizeCardText } from './recapCovers'
import { requestRecapCard } from './recapRenderClient'
import type { YearHero } from './recapYearCards'
import { buildTrackedInviteUrl } from '../../utils/general/trackedInviteUrl'

/** Below this many plays in the month the server portrait is left out. */
export const MONTH_CARD_MIN_PLAYS = 20
/** Groups read to find the most liked song's name and cover. */
const LIKED_LOOKUP_TRACKS = 500
const MONTH_ARTISTS = 5
/** The card heading holds 28 characters. */
const HEADING_LIMIT = 28
/** The persona title holds 32; "DJ do mês: " takes 11. */
const DJ_NAME_LIMIT = 18

const DAY_MS = 24 * 60 * 60 * 1000
/** History is swept at 30 days; one day of slack covers the send delay. */
export const MONTH_WINDOW_DAYS = 29
/** Liked songs read, most liked first, to find one that also played. */
const LIKED_VOTES = 100
/** DJs read to find the first one still in the server. */
const DJ_CANDIDATES = 10

export const MONTH_CARD_FILE = 'retrato-do-mes.jpg'

/**
 * The month the server portrait covers when the week ending at `boundary`
 * is the month's last: the next Sunday falls in another month. The window
 * runs from the 1st (00:00 UTC) to the boundary, clamped to the last
 * MONTH_WINDOW_DAYS so it stays inside the 30 days of track history even
 * when the boundary is the 31st and the send waits for the guild's hour.
 * Null on any other Sunday.
 */
export function monthCardDue(boundary: Date): { from: Date; to: Date } | null {
    const next = new Date(boundary.getTime() + RECAP_WEEK_MS)
    if (next.getUTCMonth() === boundary.getUTCMonth()) return null
    const monthStart = Date.UTC(
        boundary.getUTCFullYear(),
        boundary.getUTCMonth(),
        1,
    )
    const oldest = boundary.getTime() - MONTH_WINDOW_DAYS * DAY_MS
    return { from: new Date(Math.max(monthStart, oldest)), to: boundary }
}

type MonthDj = { name: string; requests: number }
type MonthTop = { track: RecapCardTrack; likes: number | null }

export type MonthCardData = {
    recap: RecapPayload
    dj: MonthDj | null
    /** Members who asked for at least one song in the month. */
    requesters: number
    top: MonthTop | null
}

/**
 * The song with the most 👍 given in the window, matched to what played in
 * the guild so it has a name and a cover. Null when nobody liked anything
 * that also played.
 */
export async function findMostLiked(
    guildId: string,
    from: Date,
    to: Date,
    getCardTracks: typeof getRecapCardTracks = getRecapCardTracks,
): Promise<MonthTop | null> {
    const votes = await getPrismaClient().userTrackFeedback.groupBy({
        by: ['trackKey'],
        where: {
            guildId,
            feedback: 'like',
            updatedAt: { gte: from, lt: to },
            expiresAt: { gt: to },
        },
        _count: { _all: true },
        orderBy: [{ _count: { trackKey: 'desc' } }, { trackKey: 'asc' }],
        take: LIKED_VOTES,
    })
    if (votes.length === 0) return null
    const tracks = await getCardTracks(
        guildId,
        from,
        to,
        recapIdentity,
        LIKED_LOOKUP_TRACKS,
    )
    const byKey = new Map<string, RecapCardTrack>()
    for (const track of tracks) {
        // Votes store normalizeTrackKey, not the recap's raw fallback key.
        const key = normalizeTrackKey(track.title, track.author)
        if (!byKey.has(key)) byKey.set(key, track)
    }
    for (const vote of votes) {
        const track = byKey.get(vote.trackKey)
        if (track) return { track, likes: vote._count._all }
    }
    return null
}

async function countRequesters(
    guildId: string,
    from: Date,
    to: Date,
): Promise<number> {
    const rows = await getPrismaClient().trackHistory.groupBy({
        by: ['playedBy'],
        where: {
            guildId,
            playedAt: { gte: from, lt: to },
            isAutoplay: false,
            playedBy: { not: null },
        },
    })
    return rows.length
}

/** The DJ's server nickname, or their username; null when they left. */
async function memberName(
    guild: Guild,
    userId: string,
): Promise<string | null> {
    try {
        const member = await guild.members.fetch(userId)
        return member.displayName
    } catch {
        return null
    }
}

/**
 * Everything the server portrait shows. The optional parts (DJ, most liked
 * song, requester count) degrade to nothing on a failed read; only the
 * month's aggregate is required, and its failure throws.
 */
export async function loadMonthCardData(
    guild: Guild,
    window: { from: Date; to: Date },
): Promise<MonthCardData> {
    const { from, to } = window
    const recap = await getWeeklyRecap(guild.id, from, to, recapIdentity)
    const soft = async <T>(
        what: string,
        read: () => Promise<T>,
        fallback: T,
    ) => {
        try {
            return await read()
        } catch (error) {
            warnLog({
                message: `recap: month ${what} unavailable`,
                data: { guildId: guild.id, error: String(error) },
            })
            return fallback
        }
    }
    const [highlights, requesters, liked] = await Promise.all([
        soft(
            'dj',
            () =>
                getRecapHighlights(
                    guild.id,
                    from,
                    to,
                    recap.plays,
                    DJ_CANDIDATES,
                ),
            null,
        ),
        soft('requesters', () => countRequesters(guild.id, from, to), 0),
        soft('liked', () => findMostLiked(guild.id, from, to), null),
    ])
    // The first DJ still in the server: one who left has no name to show.
    let dj: MonthDj | null = null
    for (const candidate of highlights?.djs ?? []) {
        const name = await memberName(guild, candidate.userId)
        if (name) {
            dj = { name, requests: candidate.requests }
            break
        }
    }
    let top = liked
    if (!top) {
        const [played] = await soft(
            'top track',
            () => getRecapCardTracks(guild.id, from, to, recapIdentity, 1),
            [] as RecapCardTrack[],
        )
        top = played ? { track: played, likes: null } : null
    }
    return {
        recap,
        dj,
        requesters,
        top,
    }
}

/** "dezembro", "December": the month as the guild's language writes it. */
export function monthName(at: Date, language: string): string {
    return new Intl.DateTimeFormat(language, {
        month: 'long',
        timeZone: 'UTC',
    }).format(at)
}

/** "GAME ROOM · DEZEMBRO", the guild name clipped to fit the heading. */
export function monthHeading(guildName: string, month: string): string {
    const room = Math.max(0, HEADING_LIMIT - month.length - 3)
    const name = sanitizeCardText(guildName, room).trim().toLocaleUpperCase()
    return name ? `${name} · ${month}` : month
}

function percent(part: number, whole: number): number {
    return whole > 0 ? Math.round((part / whole) * 100) : 0
}

export function buildMonthHero(data: MonthCardData, t: TFunction): YearHero {
    const { recap, dj, top, requesters } = data
    const liked = top?.likes != null
    let personaTitle: string
    let personaLine: string
    if (dj) {
        personaTitle = t('music.recap.month.djTitle', {
            name: sanitizeCardText(dj.name, DJ_NAME_LIMIT),
        })
        personaLine = t('music.recap.month.djLine', { count: dj.requests })
    } else if (recap.autoplayPlays * 2 >= recap.plays) {
        personaTitle = t('music.recap.month.noDjTitle')
        personaLine = t('music.recap.month.noDjLine', {
            percent: percent(recap.autoplayPlays, recap.plays),
        })
    } else {
        personaTitle = t('music.recap.month.teamTitle')
        personaLine = t('music.recap.month.teamLine', { count: requesters })
    }
    return {
        bigValue: cardHours(recap.listenedSeconds),
        bigLabel: t('music.recap.month.hoursLabel'),
        sideStats: [
            {
                value: String(recap.plays),
                label: t('music.recap.month.playsLabel'),
            },
            {
                value: String(requesters),
                label: t('music.recap.month.requestersLabel'),
            },
        ],
        topLabel: t(
            liked
                ? 'music.recap.month.likedLabel'
                : 'music.recap.month.playedLabel',
        ),
        playsLabel: t(
            liked
                ? 'music.recap.month.likesUnit'
                : 'music.recap.month.timesUnit',
            { count: top ? (top.likes ?? top.track.plays) : 0 },
        ),
        personaTitle,
        personaLine,
        artistsLabel: t('music.recap.month.artistsLabel'),
    }
}

/**
 * The server portrait: the yearly story card filled with the month's
 * numbers, the DJ of the month and the most liked song. Null when the month
 * is too quiet or the card cannot be drawn; never throws, since it rides on
 * the weekly recap and must not hold it back.
 */
export async function renderMonthCard(
    guild: Guild,
    window: { from: Date; to: Date },
    t: TFunction,
    language: string,
    deps: {
        load?: typeof loadMonthCardData
        render?: typeof requestRecapCard
    } = {},
): Promise<{ jpeg: Buffer; plays: number; name: string } | null> {
    try {
        const name = monthName(window.from, language)
        const data = await (deps.load ?? loadMonthCardData)(guild, window)
        const { recap, top } = data
        if (recap.plays < MONTH_CARD_MIN_PLAYS || !top) return null
        const track = {
            title: sanitizeCardText(top.track.title),
            author: sanitizeCardText(top.track.author),
            plays: top.likes ?? top.track.plays,
            cover: undefined as string | undefined,
        }
        const [cover] = await fetchCovers([top.track.thumbnail])
        if (cover) track.cover = cover
        const result = await (deps.render ?? requestRecapCard)({
            schemaVersion: 1,
            guildId: guild.id,
            from: recap.from,
            to: recap.to,
            plays: recap.plays,
            skips: recap.skips,
            autoplayPlays: recap.autoplayPlays,
            listenedSeconds: recap.listenedSeconds,
            heading: monthHeading(guild.name, name.toLocaleUpperCase(language)),
            topTracks: [track],
            topArtists: recap.topArtists.slice(0, MONTH_ARTISTS).map((a) => ({
                name: sanitizeCardText(a.name),
                plays: a.plays,
            })),
            hero: buildMonthHero(data, t),
        })
        if (result.ok) return { jpeg: result.jpeg, plays: recap.plays, name }
        warnLog({
            message: 'recap: month card unavailable',
            data: { guildId: guild.id, reason: result.reason },
        })
        return null
    } catch (error) {
        warnLog({
            message: 'recap: month card failed',
            data: { guildId: guild.id, error: String(error) },
        })
        return null
    }
}

/**
 * The embed that carries the portrait image under the weekly recap: a title,
 * one line on what it shows and, with a backend configured, the invite link,
 * since the card is the part people screenshot and share.
 */
export function buildMonthEmbed(t: TFunction, month: string): EmbedBuilder {
    const invite = buildTrackedInviteUrl('recap', 'month')
    const body = t('music.recap.month.embedBody')
    return new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(t('music.recap.month.embedTitle', { month }))
        .setDescription(
            invite
                ? `${body}\n\n${t('music.recap.month.inviteLine', { url: invite })}`
                : body,
        )
}
