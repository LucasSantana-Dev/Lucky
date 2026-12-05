import {
    getMemberCardTracks,
    getMemberRecap,
    type RecapPayload,
} from '../weeklyRecap'
import { warnLog } from '../../utils/general/log'
import { cardHours } from './cardHours'
import { recapIdentity } from './recapIdentity'
import { fetchCovers, sanitizeCardText } from './recapCovers'
import { requestRecapCard } from './recapRenderClient'
import { fillSlots, portraitText, type PortraitLanguage } from './portraitText'

const DAY_MS = 24 * 60 * 60 * 1000
/** Track history keeps 30 days: the portrait covers all of it. */
export const PORTRAIT_WINDOW_DAYS = 30
/** Fewer requests than this is not a portrait yet. */
export const MIN_PORTRAIT_PLAYS = 5
const PORTRAIT_ARTISTS = 5
/** The card heading holds 28 characters; "RETRATO MUSICAL · " takes 18. */
const NAME_LIMIT = 10

export { cardHours }

export type PortraitPersona = 'loyal' | 'picky' | 'explorer'

/** Story-card text, mirrors `HeroCard` in packages/render/src/lib.rs. */
export type HeroCardText = {
    bigValue: string
    bigLabel: string
    sideStats: Array<{ value: string; label: string }>
    topLabel: string
    playsLabel: string
    personaTitle: string
    personaLine: string
    artistsLabel: string
}

type CardTrack = {
    title: string
    author: string
    plays: number
    cover?: string
}

/** Request body of `POST /render/recap` for the story card. */
export type PortraitCardPayload = {
    schemaVersion: 1
    guildId: string
    from: string
    to: string
    plays: number
    skips: number
    autoplayPlays: number
    listenedSeconds: number
    heading: string
    topTracks: CardTrack[]
    topArtists: Array<{ name: string; plays: number }>
    hero: HeroCardText
}

type MemberRecap = Omit<RecapPayload, 'schemaVersion' | 'guildId'>

function percent(part: number, whole: number): number {
    return whole > 0 ? Math.round((part / whole) * 100) : 0
}

/**
 * The member's persona, from fixed rules on their own requests (no AI): the
 * first rule that matches wins, so the label is stable and explainable.
 */
export function portraitPersona(recap: MemberRecap): {
    persona: PortraitPersona
    vars: Record<string, string | number>
} {
    const top = recap.topArtists[0]
    // Thresholds compare exact counts: rounding first would let 24.5% pass.
    if (top && top.plays * 4 >= recap.plays) {
        return {
            persona: 'loyal',
            vars: {
                artist: top.name,
                percent: percent(top.plays, recap.plays),
            },
        }
    }
    const skipShare = percent(recap.skips, recap.plays)
    if (recap.plays > 0 && recap.skips * 4 >= recap.plays) {
        return {
            persona: 'picky',
            vars: { every: Math.max(2, Math.round(100 / skipShare)) },
        }
    }
    return { persona: 'explorer', vars: {} }
}

export function buildPortraitHero(
    recap: MemberRecap,
    language: PortraitLanguage,
): HeroCardText {
    const text = portraitText(language)
    const { persona, vars } = portraitPersona(recap)
    return {
        bigValue: cardHours(recap.listenedSeconds),
        bigLabel: text.hoursLabel,
        sideStats: [
            { value: String(recap.plays), label: text.playsLabel },
            {
                value: `${100 - percent(recap.skips, recap.plays)}%`,
                label: text.finishedLabel,
            },
        ],
        topLabel: text.topLabel,
        playsLabel: text.timesLabel,
        personaTitle: text.persona[persona].title,
        personaLine: fillSlots(text.persona[persona].line, vars),
        artistsLabel: text.artistsLabel,
    }
}

/**
 * The #1 request with its cover when one could be fetched. Falls back to the
 * recap's own #1 without a cover when the lookup fails. Never throws.
 */
async function topTrackWithCover(
    userId: string,
    from: Date,
    to: Date,
    fallback: MemberRecap['topTracks'][number] | undefined,
    inGuild?: string,
): Promise<CardTrack[]> {
    try {
        const [top] = await getMemberCardTracks(
            userId,
            from,
            to,
            recapIdentity,
            1,
            inGuild,
        )
        if (!top) return []
        const track: CardTrack = {
            title: sanitizeCardText(top.title),
            author: sanitizeCardText(top.author),
            plays: top.plays,
        }
        const [cover] = await fetchCovers([top.thumbnail ?? null])
        if (cover) track.cover = cover
        return [track]
    } catch (error) {
        warnLog({
            message: 'portrait: top track lookup failed',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return fallback
            ? [
                  {
                      title: sanitizeCardText(fallback.title),
                      author: sanitizeCardText(fallback.author),
                      plays: fallback.plays,
                  },
              ]
            : []
    }
}

export type PortraitResult =
    | { ok: true; jpeg: Buffer; plays: number }
    | { ok: false; reason: 'not_enough' | 'unavailable'; plays: number }

export type PortraitOptions = {
    now?: Date
    /** False when the render sidecar is turned off (RECAP_RENDER_ENABLED). */
    renderEnabled?: boolean
    /** Render sidecar base URL; the client's default when absent. */
    renderBaseUrl?: string
    /**
     * The yearly retrospective's personal card: only the requests made in
     * `guildId` during `year`, as far back as track history goes (30 days),
     * under the "MY <year>" heading.
     */
    year?: { year: number; guildId: string }
}

/**
 * The window a card covers: the last 30 days, kept inside the retrospective's
 * year when there is one (a click in January does not count January).
 */
export function portraitWindow(
    now: Date,
    year?: number,
): { from: Date; to: Date } {
    let to = now
    let from = new Date(now.getTime() - PORTRAIT_WINDOW_DAYS * DAY_MS)
    if (year !== undefined) {
        const start = new Date(Date.UTC(year, 0, 1))
        const end = new Date(Date.UTC(year + 1, 0, 1))
        if (to > end) to = end
        if (from < start) from = start
        if (from > to) from = to
    }
    return { from, to }
}

/**
 * The member's portrait card: the story card of the yearly retrospective
 * filled with their own requests of the last 30 days, in every server, or
 * with `options.year` only those in that server during that year.
 * `label` only names the render request in the caller's logs (a guild id
 * from the bot, "panel" from the backend). Never throws.
 */
export async function renderPortrait(
    userId: string,
    displayName: string,
    label: string,
    language: PortraitLanguage,
    options: PortraitOptions = {},
): Promise<PortraitResult> {
    const { from, to } = portraitWindow(
        options.now ?? new Date(),
        options.year?.year,
    )
    const inGuild = options.year?.guildId
    const text = portraitText(language)
    let plays = 0
    try {
        const recap = await getMemberRecap(
            userId,
            from,
            to,
            recapIdentity,
            PORTRAIT_ARTISTS,
            inGuild,
        )
        plays = recap.plays
        if (recap.plays < MIN_PORTRAIT_PLAYS || recap.topTracks.length === 0) {
            return { ok: false, reason: 'not_enough', plays }
        }
        if (options.renderEnabled === false) {
            return { ok: false, reason: 'unavailable', plays }
        }
        const payload: PortraitCardPayload = {
            schemaVersion: 1,
            guildId: label,
            from: recap.from,
            to: recap.to,
            plays: recap.plays,
            skips: recap.skips,
            autoplayPlays: 0,
            listenedSeconds: recap.listenedSeconds,
            heading: fillSlots(
                options.year ? text.yearHeading : text.heading,
                {
                    name: sanitizeCardText(
                        displayName,
                        NAME_LIMIT,
                    ).toLocaleUpperCase(),
                    year: options.year?.year ?? '',
                },
            ),
            topTracks: await topTrackWithCover(
                userId,
                from,
                to,
                recap.topTracks[0],
                inGuild,
            ),
            topArtists: recap.topArtists
                .slice(0, PORTRAIT_ARTISTS)
                .map((a) => ({
                    name: sanitizeCardText(a.name),
                    plays: a.plays,
                })),
            hero: buildPortraitHero(recap, language),
        }
        const result = await requestRecapCard(payload, {
            baseUrl: options.renderBaseUrl,
        })
        if (result.ok) return { ok: true, jpeg: result.jpeg, plays }
        warnLog({
            message: 'portrait: card unavailable',
            data: { label, reason: result.reason },
        })
        return { ok: false, reason: 'unavailable', plays }
    } catch (error) {
        warnLog({
            message: 'portrait: failed',
            data: {
                label,
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return { ok: false, reason: 'unavailable', plays }
    }
}
