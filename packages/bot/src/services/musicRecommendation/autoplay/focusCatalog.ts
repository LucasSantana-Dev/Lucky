import type { TrackHistoryEntry } from '@lucky/shared/services'
import { hasArtistKey, normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { searchDeezerCatalogTracks } from '@lucky/shared/utils/deezer/deezerCatalog'
import {
    getArtistTopTracks,
    getSimilarArtists,
    getTagTopTracks,
} from '../../../lastfm'
import { spotifyTasteOfMembers } from '../../../spotify/spotifyListeningTaste'
import { shuffled } from '../../../utils/general/shuffled'
import { normalizeTrackKey } from '../../../utils/music/trackNormalization'
import { HIT_SEEDS, type SeedSong } from '../../onboarding/hitSeeds'
import { getServerPlaylist } from '../../serverPlaylist/serverPlaylist'
import { recommendationFeedbackService } from '../feedbackService'
import { isLiveVersion } from './liveVersion'
import type { SessionFocus } from './sessionFocus'
import { rankTasteArtists } from './tasteArtists'

const ARTIST_SONGS = 100
const GENRE_SONGS = 200
/** Best known songs come first, but not in the same order every session. */
const SHUFFLE_BLOCK = 20
const DJ_FAVOURITES = 30
// 6 + 3 + 6 Last.fm calls per DJ session. Its limit is per account, and going
// over it pauses every read, autoplay's included.
const DJ_TASTE_ARTISTS = 6
const DJ_TASTE_SONGS = 12
const DJ_SIMILAR_TO = 3
const DJ_SIMILAR_PER_ARTIST = 2
const DJ_SIMILAR_SONGS = 6
/** With fewer songs than this the mix would loop, so hits everyone knows join. */
const DJ_MIN_SONGS = 10
const DJ_POPULAR_SONGS = 50
const SPOTIFY_TASTE_WAIT_MS = 1_500

export type FocusCatalogInput = {
    guildId: string
    memberIds: readonly string[]
    history: readonly TrackHistoryEntry[]
    blockedArtistKeys: ReadonlySet<string>
}

function shuffledInBlocks(songs: SeedSong[]): SeedSong[] {
    const out: SeedSong[] = []
    for (let i = 0; i < songs.length; i += SHUFFLE_BLOCK) {
        out.push(...shuffled(songs.slice(i, i + SHUFFLE_BLOCK)))
    }
    return out
}

function uniqueStudioSongs(songs: SeedSong[]): SeedSong[] {
    const seen = new Set<string>()
    return songs.filter((song) => {
        if (isLiveVersion({ title: song.title, author: song.artist })) {
            return false
        }
        const key = normalizeTrackKey(song.title, song.artist)
        if (seen.has(key)) return false
        seen.add(key)
        return true
    })
}

async function artistSongs(name: string): Promise<SeedSong[]> {
    const songs = await getArtistTopTracks(name, ARTIST_SONGS)
    if (songs.length > 0) return shuffledInBlocks(songs)
    const wanted = normalizeArtistKey(name)
    const hits = await searchDeezerCatalogTracks(
        `artist:"${name.replaceAll('"', '')}"`,
        25,
    )
    return shuffledInBlocks(
        hits.filter((hit) => normalizeArtistKey(hit.artist) === wanted),
    )
}

/** One from each list in turn, until all are used up. */
function interleave(lists: SeedSong[][]): SeedSong[] {
    const longest = Math.max(0, ...lists.map((list) => list.length))
    const out: SeedSong[] = []
    for (let i = 0; i < longest; i++) {
        for (const list of lists) if (list[i]) out.push(list[i])
    }
    return out
}

/**
 * The DJ mix: what this server asks for most, more by the artists the call
 * likes, and artists close to those, one of each in turn.
 */
async function djSongs(input: FocusCatalogInput): Promise<SeedSong[]> {
    const { guildId, memberIds, history, blockedArtistKeys } = input
    const [favourites, preferredNames, spotify] = await Promise.all([
        getServerPlaylist(guildId, new Date(), DJ_FAVOURITES).catch(() => []),
        recommendationFeedbackService.getPreferredArtistNames(
            guildId,
            memberIds,
        ),
        spotifyTasteOfMembers(memberIds, SPOTIFY_TASTE_WAIT_MS),
    ])
    const artists = rankTasteArtists({
        preferredNames,
        history,
        memberIds,
        excludeKeys: blockedArtistKeys,
        spotify,
    }).slice(0, DJ_TASTE_ARTISTS)
    const [taste, similarNames] = await Promise.all([
        Promise.all(
            artists.map((a) => getArtistTopTracks(a.name, DJ_TASTE_SONGS)),
        ),
        Promise.all(
            artists
                .slice(0, DJ_SIMILAR_TO)
                .map((a) => getSimilarArtists(a.name, DJ_SIMILAR_PER_ARTIST)),
        ),
    ])
    const known = new Set(artists.map((a) => a.key))
    const names = new Map(
        similarNames
            .flat()
            .map((a) => [normalizeArtistKey(a.name), a.name] as const)
            .filter(([key]) => key && !known.has(key)),
    )
    const similar = await Promise.all(
        [...names.values()].map((name) =>
            getArtistTopTracks(name, DJ_SIMILAR_SONGS),
        ),
    )
    const mix = interleave([
        shuffled(
            favourites.map(({ title, author }) => ({ title, artist: author })),
        ),
        shuffled(taste.flat()),
        shuffled(similar.flat()),
    ])
    if (mix.length >= DJ_MIN_SONGS) return mix
    // The seeds are few and always there; the tag keeps the mix from looping.
    const popular = await getTagTopTracks('pop', DJ_POPULAR_SONGS)
    return [...mix, ...shuffled([...HIT_SEEDS, ...popular])]
}

// One read per focus: a refill every song would ask Last.fm for the same list.
const catalogs = new WeakMap<SessionFocus, Promise<SeedSong[]>>()

/**
 * The songs a focus may play, in the order to try them. Artists the call
 * blocked are left out, except when the focus is that artist: then somebody
 * asked for them by name.
 */
export function focusCatalog(
    focus: SessionFocus,
    input: FocusCatalogInput,
): Promise<SeedSong[]> {
    const known = catalogs.get(focus)
    if (known) return known
    const read = loadCatalog(focus, input).then((songs) => {
        // Empty may be an outage, so the next refill asks again.
        if (songs.length === 0) catalogs.delete(focus)
        return songs
    })
    catalogs.set(focus, read)
    read.catch(() => catalogs.delete(focus))
    return read
}

async function loadCatalog(
    focus: SessionFocus,
    input: FocusCatalogInput,
): Promise<SeedSong[]> {
    if (focus.kind === 'artist') {
        return uniqueStudioSongs(await artistSongs(focus.name))
    }
    const songs =
        focus.kind === 'dj'
            ? await djSongs(input)
            : shuffledInBlocks(await getTagTopTracks(focus.name, GENRE_SONGS))
    return uniqueStudioSongs(songs).filter(
        (song) => !hasArtistKey(input.blockedArtistKeys, song.artist),
    )
}
