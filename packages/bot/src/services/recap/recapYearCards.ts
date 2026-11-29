import type { TFunction } from 'i18next'
import {
    getRecapCardTracks,
    type YearRecapPayload,
} from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import { recapIdentity } from './recapIdentity'
import { fetchCovers, sanitizeCardText } from './recapCovers'
import { requestRecapCard } from './recapRenderClient'
import type { RecapCardPayload, RecapCardTrack } from './recapCard'

const DAY_MS = 24 * 60 * 60 * 1000
/** Track history keeps 30 days: covers come from what played in it. */
const COVER_LOOKBACK_DAYS = 30
/** Groups read to find covers for the year's top tracks. */
const COVER_LOOKUP_TRACKS = 200
const GRID_TRACKS = 25
const HERO_ARTISTS = 5

/** Story-card text, mirrors `HeroCard` in packages/render/src/lib.rs. */
export type YearHero = {
    bigValue: string
    bigLabel: string
    sideStats: Array<{ value: string; label: string }>
    topLabel: string
    playsLabel: string
    personaTitle: string
    personaLine: string
    artistsLabel: string
}

export type YearCardPayload = RecapCardPayload & {
    heading: string
    hero?: YearHero
}

export type YearPersona = 'loyal' | 'autoplay' | 'picky' | 'dj' | 'eclectic'

function percent(part: number, whole: number): number {
    return whole > 0 ? Math.round((part / whole) * 100) : 0
}

/**
 * The server's persona, from fixed rules on the year's numbers (no AI): the
 * first rule that matches wins, so the label is stable and explainable.
 */
export function yearPersona(recap: YearRecapPayload): {
    persona: YearPersona
    vars: Record<string, string | number>
} {
    const autoplayShare = percent(recap.autoplayPlays, recap.plays)
    if (autoplayShare >= 50) {
        return { persona: 'autoplay', vars: { percent: autoplayShare } }
    }
    const top = recap.topArtists[0]
    const requested = recap.plays - recap.autoplayPlays
    const topShare = top ? percent(top.plays, Math.max(requested, 1)) : 0
    if (top && topShare >= 25) {
        return {
            persona: 'loyal',
            vars: { artist: top.name, percent: topShare },
        }
    }
    const skipShare = percent(recap.skips, recap.plays)
    if (skipShare >= 25) {
        return {
            persona: 'picky',
            vars: { every: Math.max(2, Math.round(100 / skipShare)) },
        }
    }
    if (100 - autoplayShare >= 80) {
        return { persona: 'dj', vars: { percent: 100 - autoplayShare } }
    }
    return { persona: 'eclectic', vars: { count: recap.artistCount } }
}

/** "52H", or minutes under an hour. */
export function yearHours(seconds: number): string {
    const hours = Math.floor(seconds / 3600)
    return hours > 0 ? `${hours}H` : `${Math.floor(seconds / 60)}MIN`
}

export function buildYearHero(recap: YearRecapPayload, t: TFunction): YearHero {
    const { persona, vars } = yearPersona(recap)
    return {
        bigValue: yearHours(recap.listenedSeconds),
        bigLabel: t('music.recap.yearHeroHoursLabel'),
        sideStats: [
            {
                value: String(recap.plays),
                label: t('music.recap.yearHeroPlaysLabel'),
            },
            {
                value: `${100 - percent(recap.autoplayPlays, recap.plays)}%`,
                label: t('music.recap.yearHeroRequestedLabel'),
            },
        ],
        topLabel: t('music.recap.yearHeroTopLabel'),
        playsLabel: t('music.recap.yearHeroTimesLabel'),
        personaTitle: t(`music.recap.yearPersona.${persona}.title`),
        personaLine: t(`music.recap.yearPersona.${persona}.line`, vars),
        artistsLabel: t('music.recap.yearHeroArtistsLabel'),
    }
}

/**
 * Covers for the year's tracks. Stored weeks keep no thumbnails, so they are
 * looked up among the last 30 days of plays; a song not played lately keeps
 * the placeholder tile. Never throws.
 */
async function yearTracksWithCovers(
    recap: YearRecapPayload,
    now: Date,
): Promise<RecapCardTrack[]> {
    const thumbs = new Map<string, string>()
    try {
        const recent = await getRecapCardTracks(
            recap.guildId,
            new Date(now.getTime() - COVER_LOOKBACK_DAYS * DAY_MS),
            now,
            recapIdentity,
            COVER_LOOKUP_TRACKS,
        )
        for (const track of recent) {
            if (!track.thumbnail) continue
            const key = recapIdentity.track(track.title, track.author).key
            if (!thumbs.has(key)) thumbs.set(key, track.thumbnail)
        }
    } catch (error) {
        warnLog({
            message: 'recap year: cover lookup failed',
            data: {
                guildId: recap.guildId,
                error: error instanceof Error ? error.message : String(error),
            },
        })
    }
    const tracks = recap.topTracks.slice(0, GRID_TRACKS)
    const urls = tracks.map(
        (t) => thumbs.get(recapIdentity.track(t.title, t.author).key) ?? null,
    )
    const unique = [...new Set(urls.filter(Boolean))] as string[]
    const fetched = await fetchCovers(unique)
    const byUrl = new Map(unique.map((url, i) => [url, fetched[i]]))
    return tracks.map((t, i) => {
        const track: RecapCardTrack = {
            title: sanitizeCardText(t.title),
            author: sanitizeCardText(t.author),
            plays: t.plays,
        }
        const url = urls[i]
        const cover = url ? byUrl.get(url) : null
        if (cover) track.cover = cover
        return track
    })
}

/** The two card requests: the story card and the top tracks grid. */
export async function buildYearCardPayloads(
    recap: YearRecapPayload,
    t: TFunction,
    now: Date,
): Promise<{ hero: YearCardPayload; grid: YearCardPayload }> {
    const tracks = await yearTracksWithCovers(recap, now)
    const base = {
        schemaVersion: 1 as const,
        guildId: recap.guildId,
        from: recap.from,
        to: recap.to,
        plays: recap.plays,
        skips: recap.skips,
        autoplayPlays: recap.autoplayPlays,
        listenedSeconds: recap.listenedSeconds,
        topArtists: recap.topArtists.slice(0, HERO_ARTISTS).map((a) => ({
            name: sanitizeCardText(a.name),
            plays: a.plays,
        })),
    }
    const heading = t('music.recap.yearCardHeading', { year: recap.year })
    return {
        hero: {
            ...base,
            heading,
            topTracks: tracks.slice(0, 1),
            hero: buildYearHero(recap, t),
        },
        grid: {
            ...base,
            heading: t('music.recap.yearGridHeading', { year: recap.year }),
            topTracks: tracks,
        },
    }
}

/**
 * Renders the story card and the grid, in that order. A card that fails is
 * null and the post falls back to text for it. Never throws.
 */
export async function renderYearCards(
    recap: YearRecapPayload,
    t: TFunction,
    now: Date,
): Promise<{ hero: Buffer | null; grid: Buffer | null }> {
    if (!isRecapRenderEnabled() || recap.topTracks.length === 0) {
        return { hero: null, grid: null }
    }
    try {
        const { hero, grid } = await buildYearCardPayloads(recap, t, now)
        // One after the other: the sidecar renders one card at a time.
        const heroResult = await requestRecapCard(hero)
        const gridResult = await requestRecapCard(grid)
        const jpeg = (r: typeof heroResult, card: string) => {
            if (r.ok) return r.jpeg
            warnLog({
                message: 'recap year: card unavailable',
                data: { guildId: recap.guildId, card, reason: r.reason },
            })
            return null
        }
        return {
            hero: jpeg(heroResult, 'hero'),
            grid: jpeg(gridResult, 'grid'),
        }
    } catch (error) {
        warnLog({
            message: 'recap year: cards failed',
            data: {
                guildId: recap.guildId,
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return { hero: null, grid: null }
    }
}
