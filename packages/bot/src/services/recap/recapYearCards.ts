import type { TFunction } from 'i18next'
import {
    getRecapCardTracks,
    type YearRecapPayload,
} from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { cardHours } from '@lucky/shared/services/render/cardHours'
import { isRecapRenderEnabled } from '../../config/featureFlags'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'
import {
    fetchCovers,
    sanitizeCardText,
} from '@lucky/shared/services/render/recapCovers'
import { requestRecapCard } from '@lucky/shared/services/render/recapRenderClient'
import type { RecapCardPayload, RecapCardTrack } from './recapCard'
import {
    lookupYearSound,
    PHOTO_ARTISTS,
    type YearSound,
} from './recapYearSound'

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

/** Sound-card text and data, mirrors `SoundCard` in packages/render/src/lib.rs. */
export type YearSoundCard = {
    genresLabel: string
    genres: Array<{ name: string; percent: number }>
    albumLabel: string
    album?: { title: string; artist: string; plays: number; cover?: string }
    artistsLabel: string
    playsLabel: string
}

export type YearCardPayload = Omit<RecapCardPayload, 'topArtists'> & {
    topArtists: Array<{ name: string; plays: number; photo?: string }>
    heading: string
    hero?: YearHero
    sound?: YearSoundCard
}

export type YearCards = {
    hero: Buffer | null
    sound: Buffer | null
    grid: Buffer | null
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
export const yearHours = cardHours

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
    albumArt: Array<string | null>,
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
    // Square album art when Spotify found the song, else the played thumbnail.
    const urls = tracks.map(
        (t, i) =>
            albumArt[i] ??
            thumbs.get(recapIdentity.track(t.title, t.author).key) ??
            null,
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

/**
 * The sound card, or null when neither genres nor an album came back: the
 * artist photos alone repeat the story card.
 */
async function buildSoundCard(
    sound: YearSound,
    recap: YearRecapPayload,
    t: TFunction,
): Promise<{
    card: YearSoundCard
    artists: YearCardPayload['topArtists']
} | null> {
    if (sound.genres.length === 0 && !sound.album) return null
    const artists = recap.topArtists.slice(0, PHOTO_ARTISTS)
    const [albumCover, ...photos] = await fetchCovers([
        sound.album?.coverUrl ?? null,
        ...artists.map((_, i) => sound.artistPhotos[i] ?? null),
    ])
    const card: YearSoundCard = {
        genresLabel: t('music.recap.yearSoundGenresLabel'),
        genres: sound.genres.map((g) => ({
            name: sanitizeCardText(g.name, 40).toLocaleUpperCase(),
            percent: g.percent,
        })),
        albumLabel: t('music.recap.yearSoundAlbumLabel'),
        artistsLabel: t('music.recap.yearHeroArtistsLabel'),
        playsLabel: t('music.recap.yearHeroTimesLabel'),
    }
    if (sound.album) {
        card.album = {
            title: sanitizeCardText(sound.album.title),
            artist: sanitizeCardText(sound.album.artist),
            plays: sound.album.plays,
        }
        if (albumCover) card.album.cover = albumCover
    }
    return {
        card,
        artists: artists.map((a, i) => {
            const artist: { name: string; plays: number; photo?: string } = {
                name: sanitizeCardText(a.name),
                plays: a.plays,
            }
            if (photos[i]) artist.photo = photos[i]
            return artist
        }),
    }
}

/** The card requests: the story card, the sound card and the top tracks grid. */
export async function buildYearCardPayloads(
    recap: YearRecapPayload,
    t: TFunction,
    now: Date,
    lookup: typeof lookupYearSound = lookupYearSound,
): Promise<{
    hero: YearCardPayload
    sound: YearCardPayload | null
    grid: YearCardPayload
}> {
    const yearSound = await lookup(recap)
    const tracks = await yearTracksWithCovers(recap, now, yearSound.trackCovers)
    const sound = await buildSoundCard(yearSound, recap, t)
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
        sound: sound && {
            ...base,
            heading: t('music.recap.yearSoundHeading', { year: recap.year }),
            topTracks: [],
            topArtists: sound.artists,
            sound: sound.card,
        },
        grid: {
            ...base,
            heading: t('music.recap.yearGridHeading', { year: recap.year }),
            topTracks: tracks,
        },
    }
}

/** One card from the sidecar, or null (logged) when it is unavailable. */
async function renderOne(
    payload: YearCardPayload | null,
    card: string,
    guildId: string,
): Promise<Buffer | null> {
    if (!payload) return null
    const result = await requestRecapCard(payload)
    if (result.ok) return result.jpeg
    warnLog({
        message: 'recap year: card unavailable',
        data: { guildId, card, reason: result.reason },
    })
    return null
}

/**
 * Renders the story card, the sound card and the grid, in that order. A card
 * that fails is null and the post goes on without it (text when the story
 * card fails). Never throws.
 */
export async function renderYearCards(
    recap: YearRecapPayload,
    t: TFunction,
    now: Date,
): Promise<YearCards> {
    if (!isRecapRenderEnabled() || recap.topTracks.length === 0) {
        return { hero: null, sound: null, grid: null }
    }
    try {
        const payloads = await buildYearCardPayloads(recap, t, now)
        // One after the other: the sidecar renders one card at a time.
        const hero = await renderOne(payloads.hero, 'hero', recap.guildId)
        const sound = await renderOne(payloads.sound, 'sound', recap.guildId)
        const grid = await renderOne(payloads.grid, 'grid', recap.guildId)
        return { hero, sound, grid }
    } catch (error) {
        warnLog({
            message: 'recap year: cards failed',
            data: {
                guildId: recap.guildId,
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return { hero: null, sound: null, grid: null }
    }
}
