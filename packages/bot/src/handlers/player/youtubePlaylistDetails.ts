import { AsyncLocalStorage } from 'node:async_hooks'
import { Util } from 'discord-player'
import type { BaseExtractor, Track } from 'discord-player'
import { infoLog } from '@lucky/shared/utils'

/**
 * YouTube now lists playlist videos as LockupView nodes, and
 * discord-player-youtubei (3.1.0, and still 3.1.4) builds those tracks with
 * no duration and no author. A song without a duration never had its next
 * song loaded ahead of time (289 song changes in the week to 2026-12-23), and
 * its card showed no artist. youtubei.js does parse both, so this reads them
 * from the same answer and fills the tracks in. No extra request is made.
 */

type Details = { durationMs: number; author: string }

type TextPart = {
    text?: {
        text?: string
        endpoint?: { payload?: { browseId?: unknown } }
    } | null
}

type LockupNode = {
    content_id?: unknown
    duration?: { seconds?: number }
    metadata?: {
        metadata?: {
            metadata_rows?: { metadata_parts?: TextPart[] }[]
        } | null
    } | null
}

type PlaylistPage = {
    info?: { author?: object | null }
    videos: Iterable<unknown>
    getContinuation(): Promise<PlaylistPage>
}

type Innertube = { getPlaylist(id: string): Promise<PlaylistPage> }

const loading = new AsyncLocalStorage<Map<string, Details>>()

/** The channel name: the one text of the node that links to a channel. */
function channelName(node: LockupNode): string {
    const rows = node.metadata?.metadata?.metadata_rows ?? []
    for (const part of rows.flatMap((row) => row.metadata_parts ?? [])) {
        const browseId = part.text?.endpoint?.payload?.browseId
        if (typeof browseId === 'string' && browseId.startsWith('UC')) {
            return part.text?.text?.trim() ?? ''
        }
    }
    return ''
}

function collect(page: PlaylistPage, found: Map<string, Details>): void {
    for (const node of page.videos as Iterable<LockupNode>) {
        if (typeof node.content_id !== 'string') continue
        found.set(node.content_id, {
            durationMs: (node.duration?.seconds ?? 0) * 1_000,
            author: channelName(node),
        })
    }
}

/** Reads each page of a playlist as the extractor walks through it. */
function watchPages(
    page: PlaylistPage,
    found: Map<string, Details>,
): PlaylistPage {
    collect(page, found)
    const next = page.getContinuation.bind(page)
    page.getContinuation = async () => watchPages(await next(), found)
    return page
}

function fill(track: Track, found: Map<string, Details>): boolean {
    const id = /[?&]v=([\w-]{11})/.exec(track.url)?.[1]
    const details = id ? found.get(id) : undefined
    if (!details) return false
    if (!track.author && details.author) {
        track.author = details.author
        track.description = `${track.title} by ${track.author}`
    }
    if (track.durationMS > 0 || details.durationMs <= 0) return false
    track.duration = Util.buildTimeCode(Util.parseMS(details.durationMs))
    return true
}

/** Gives the songs of a YouTube playlist their duration and channel name. */
export function fillYoutubePlaylistDetails(extractor: BaseExtractor): void {
    const { innertube } = extractor as unknown as { innertube?: Innertube }
    if (!innertube) return

    const getPlaylist = innertube.getPlaylist.bind(innertube)
    innertube.getPlaylist = async (id) => {
        const page = await getPlaylist(id)
        // An album (OLAK5uy_...) has no owner, and the extractor reads
        // `info.author.name` without a check, so the whole link failed.
        if (page.info) page.info.author ??= {}
        const found = loading.getStore()
        return found ? watchPages(page, found) : page
    }

    const handle = extractor.handle.bind(extractor)
    extractor.handle = async (query, context) => {
        const found = new Map<string, Details>()
        const result = await loading.run(found, () => handle(query, context))
        if (found.size === 0) return result
        const filled = result.tracks.filter((track) => fill(track, found))
        infoLog({
            message: 'YouTube playlist: durations filled in',
            data: { tracks: result.tracks.length, filled: filled.length },
        })
        return result
    }
}
