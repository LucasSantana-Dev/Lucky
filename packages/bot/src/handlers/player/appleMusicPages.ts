import { Internal } from '@discord-player/extractor'
import { warnLog } from '@lucky/shared/utils'

/**
 * Apple changed the data in its pages, and @discord-player/extractor (7.2.0,
 * the latest) can no longer read it. Albums and playlists found no Tracks,
 * and a song came back with the artist "Apple Music", so the bridge searched
 * for the title alone and could play another song of the same name. This
 * reads the current pages, and the extractor builds its Tracks from them.
 *
 * Nothing here may throw: discord-player answers an extractor that throws by
 * giving the link to all the others, and one of them searches it as text.
 */

const APPLE_MUSIC = 'https://music.apple.com'
const PAGE_TIMEOUT_MS = 10_000

type Item = {
    title?: string
    /** On the page of a song. */
    artists?: string
    /** In the list of an album or playlist. */
    artistName?: string
    /** Milliseconds. Missing when Apple sells the song but does not stream it. */
    duration?: number
    /** On an album or playlist: its artist, or who made it. */
    subtitleLinks?: { title?: string }[] | null
    artwork?: { dictionary?: { url?: string } } | null
    contentDescriptor?: { url?: string; identifiers?: { storeAdamID?: string } }
}

/** What we read of the `serialized-server-data` script. */
type PageData = {
    data: { data: { sections: { itemKind?: string; items?: Item[] }[] } }[]
}

type Page = {
    html: string
    /** Every item of one kind. An album has a list for each of its discs. */
    items: (kind: string) => Item[]
}

async function readPage(path: string): Promise<Page> {
    const response = await fetch(`${APPLE_MUSIC}${path}`, {
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`Apple answered ${response.status}`)
    const html = await response.text()
    const json = html
        .split('id="serialized-server-data">')[1]
        ?.split('</script>')[0]
    if (!json) throw new Error('The page has no data')
    const { sections } = (JSON.parse(json) as PageData).data[0].data
    return {
        html,
        items: (kind) =>
            sections
                .filter((section) => section.itemKind === kind)
                .flatMap((section) => section.items ?? []),
    }
}

function coverOf(item: Item): string | undefined {
    return item.artwork?.dictionary?.url
        ?.replace('{w}x{h}', '600x600')
        .replace('{f}', 'jpg')
}

/** What the extractor builds a Track from, or null without title or artist. */
function toSong(
    item: Item,
    artist: string | undefined,
    durationMs: number | undefined,
    cover: string | undefined,
) {
    const { title, contentDescriptor } = item
    if (!title || !artist || !contentDescriptor?.url) return null
    return {
        id: contentDescriptor.identifiers?.storeAdamID,
        title,
        artist: { name: artist },
        duration: durationMs ?? '0:00',
        url: contentDescriptor.url,
        thumbnail: cover ?? '',
    }
}

/** The duration is not in the data of a song page, only in a tag: PT4M55S. */
function songDurationMs(html: string): number | undefined {
    const [, hours, minutes, seconds] =
        /"music:song:duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/.exec(
            html,
        ) ?? []
    const total =
        Number(hours ?? 0) * 3600 +
        Number(minutes ?? 0) * 60 +
        Number(seconds ?? 0)
    return total > 0 ? total * 1_000 : undefined
}

async function readSong(link: string) {
    const url = new URL(link)
    const [, store, ...rest] = url.pathname.split('/')
    const id = url.searchParams.get('i') ?? rest.at(-1)
    const { html, items } = await readPage(`/${store}/song/${id}`)
    const [header] = items('songDetailHeader')
    const song =
        header &&
        toSong(header, header.artists, songDurationMs(html), coverOf(header))
    if (!song) throw new Error('The page has no song')
    return song
}

async function readList(link: string) {
    const { items } = await readPage(new URL(link).pathname)
    const [header] = items('containerDetailHeaderLockup')
    const cover = header && coverOf(header)
    const tracks = items('trackLockup')
        .map((item) =>
            toSong(
                item,
                item.artistName,
                item.duration,
                coverOf(item) ?? cover,
            ),
        )
        .filter((song) => song !== null)
    if (!header?.title || tracks.length === 0) {
        throw new Error('The page has no songs')
    }
    return {
        id: header.contentDescriptor?.identifiers?.storeAdamID,
        title: header.title,
        artist: { name: header.subtitleLinks?.[0]?.title ?? '' },
        url: header.contentDescriptor?.url ?? link,
        thumbnail: cover ?? '',
        tracks,
    }
}

/** Null is how the extractor is told that there is nothing to play. */
function orNull<T>(read: (link: string) => Promise<T>) {
    return async (link: string): Promise<T | null> => {
        try {
            return await read(link)
        } catch (error) {
            warnLog({
                message: 'Apple Music page could not be read',
                data: { link, error: String(error) },
            })
            return null
        }
    }
}

/** Makes the installed Apple Music extractor read links with the code above. */
export function useAppleMusicPages(): void {
    Internal.AppleMusic.getSongInfo = orNull(readSong)
    Internal.AppleMusic.getAlbumInfo = orNull(readList)
    Internal.AppleMusic.getPlaylistInfo = orNull(readList)
}
