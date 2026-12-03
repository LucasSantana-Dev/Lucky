import type { TFunction } from 'i18next'
import {
    getMemberCardTracks,
    getMemberRecap,
    type RecapPayload,
} from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import { recapIdentity } from '../recap/recapIdentity'
import { fetchCovers, sanitizeCardText } from '../recap/recapCovers'
import { requestRecapCard } from '../recap/recapRenderClient'
import type { RecapCardTrack } from '../recap/recapCard'
import {
    yearHours,
    type YearCardPayload,
    type YearHero,
} from '../recap/recapYearCards'

const DAY_MS = 24 * 60 * 60 * 1000
/** Track history keeps 30 days: the portrait covers all of it. */
export const PORTRAIT_WINDOW_DAYS = 30
/** Fewer requests than this is not a portrait yet. */
export const MIN_PORTRAIT_PLAYS = 5
const PORTRAIT_ARTISTS = 5
/** The card heading holds 28 characters; "RETRATO MUSICAL · " takes 18. */
const NAME_LIMIT = 10

export type PortraitPersona = 'loyal' | 'picky' | 'explorer'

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

export function buildPortraitHero(recap: MemberRecap, t: TFunction): YearHero {
    const { persona, vars } = portraitPersona(recap)
    return {
        bigValue: yearHours(recap.listenedSeconds),
        bigLabel: t('music.portrait.card.hoursLabel'),
        sideStats: [
            {
                value: String(recap.plays),
                label: t('music.portrait.card.playsLabel'),
            },
            {
                value: `${100 - percent(recap.skips, recap.plays)}%`,
                label: t('music.portrait.card.finishedLabel'),
            },
        ],
        topLabel: t('music.portrait.card.topLabel'),
        playsLabel: t('music.portrait.card.timesLabel'),
        personaTitle: t(`music.portrait.persona.${persona}.title`),
        personaLine: t(`music.portrait.persona.${persona}.line`, vars),
        artistsLabel: t('music.portrait.card.artistsLabel'),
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
): Promise<RecapCardTrack[]> {
    try {
        const [top] = await getMemberCardTracks(
            userId,
            from,
            to,
            recapIdentity,
            1,
        )
        if (!top) return []
        const track: RecapCardTrack = {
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

/**
 * The member's portrait card: the story card of the yearly retrospective
 * filled with their own requests of the last 30 days, in every server.
 * `guildId` only labels the render request. Never throws.
 */
export async function renderPortrait(
    userId: string,
    displayName: string,
    guildId: string,
    t: TFunction,
    now = new Date(),
): Promise<PortraitResult> {
    const to = now
    const from = new Date(now.getTime() - PORTRAIT_WINDOW_DAYS * DAY_MS)
    let plays = 0
    try {
        const recap = await getMemberRecap(
            userId,
            from,
            to,
            recapIdentity,
            PORTRAIT_ARTISTS,
        )
        plays = recap.plays
        if (recap.plays < MIN_PORTRAIT_PLAYS || recap.topTracks.length === 0) {
            return { ok: false, reason: 'not_enough', plays }
        }
        if (!isRecapRenderEnabled()) {
            return { ok: false, reason: 'unavailable', plays }
        }
        const payload: YearCardPayload = {
            schemaVersion: 1,
            guildId,
            from: recap.from,
            to: recap.to,
            plays: recap.plays,
            skips: recap.skips,
            autoplayPlays: 0,
            listenedSeconds: recap.listenedSeconds,
            heading: t('music.portrait.card.heading', {
                name: sanitizeCardText(
                    displayName,
                    NAME_LIMIT,
                ).toLocaleUpperCase(),
            }),
            topTracks: await topTrackWithCover(
                userId,
                from,
                to,
                recap.topTracks[0],
            ),
            topArtists: recap.topArtists
                .slice(0, PORTRAIT_ARTISTS)
                .map((a) => ({
                    name: sanitizeCardText(a.name),
                    plays: a.plays,
                })),
            hero: buildPortraitHero(recap, t),
        }
        const result = await requestRecapCard(payload)
        if (result.ok) return { ok: true, jpeg: result.jpeg, plays }
        warnLog({
            message: 'portrait: card unavailable',
            data: { guildId, reason: result.reason },
        })
        return { ok: false, reason: 'unavailable', plays }
    } catch (error) {
        warnLog({
            message: 'portrait: failed',
            data: {
                guildId,
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return { ok: false, reason: 'unavailable', plays }
    }
}
