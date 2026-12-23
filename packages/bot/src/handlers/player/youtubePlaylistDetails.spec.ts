jest.mock('@lucky/shared/utils', () => ({ infoLog: jest.fn() }))

import { Track } from 'discord-player'
import type { BaseExtractor } from 'discord-player'
import { fillYoutubePlaylistDetails } from './youtubePlaylistDetails'

const FIRST = 'aaaaaaaaaaa'
const SECOND = 'bbbbbbbbbbb'
const context = {} as never

type Page = { videos: unknown[]; getContinuation: () => Promise<Page> }

const part = (text: string, browseId?: string) => ({
    text: { text, endpoint: browseId ? { payload: { browseId } } : undefined },
})

/** A playlist video as youtubei.js parses it today (LockupView). */
function lockup(id: string, seconds: number, channel: string) {
    return {
        content_id: id,
        duration: { seconds },
        metadata: {
            metadata: {
                metadata_rows: [
                    { metadata_parts: [part('1M views', 'VLPL1')] },
                    { metadata_parts: [part(channel, 'UC123')] },
                ],
            },
        },
    }
}

function page(videos: unknown[], next?: Page): Page {
    return {
        videos,
        getContinuation: async () => {
            if (!next) throw new Error('no more pages')
            return next
        },
    }
}

function song(id: string, data: Record<string, unknown> = {}): Track {
    return new Track(
        {} as never,
        {
            title: 'Song',
            url: `https://www.youtube.com/watch?v=${id}`,
            ...data,
        } as never,
    )
}

/** An extractor that walks `pages` pages, then answers with `tracks`. */
function extractorFor(first: Page, tracks: Track[], pages = 1): BaseExtractor {
    const innertube = { getPlaylist: async (_id: string) => first }
    const extractor = {
        innertube,
        handle: async () => {
            let current = await innertube.getPlaylist('PL1')
            for (let i = 1; i < pages; i++) {
                current = await current.getContinuation()
            }
            return { playlist: null, tracks }
        },
    } as unknown as BaseExtractor
    fillYoutubePlaylistDetails(extractor)
    return extractor
}

describe('fillYoutubePlaylistDetails', () => {
    it('gives a playlist song its duration and channel name', async () => {
        const track = song(FIRST)
        expect(track.durationMS).toBeNaN()

        await extractorFor(page([lockup(FIRST, 225, 'Some Channel')]), [
            track,
        ]).handle('link', context)

        expect(track.durationMS).toBe(225_000)
        expect(track.author).toBe('Some Channel')
        expect(track.description).toBe('Song by Some Channel')
    })

    it('covers the later pages of a long playlist', async () => {
        const tracks = [song(FIRST), song(SECOND)]
        const pages = page(
            [lockup(FIRST, 60, 'A')],
            page([lockup(SECOND, 3_723, 'B')]),
        )

        await extractorFor(pages, tracks, 2).handle('link', context)

        expect(tracks.map((track) => track.durationMS)).toEqual([
            60_000, 3_723_000,
        ])
    })

    it('keeps the details a song already has', async () => {
        const track = song(FIRST, { duration: '2:00', author: 'Artist' })

        await extractorFor(page([lockup(FIRST, 225, 'Channel')]), [
            track,
        ]).handle('link', context)

        expect(track.durationMS).toBe(120_000)
        expect(track.author).toBe('Artist')
    })

    it('leaves a video without a length or a channel link as it was', async () => {
        const track = song(FIRST)
        const node = { content_id: FIRST, duration: { seconds: 0 } }

        await extractorFor(page([node]), [track]).handle('link', context)

        expect(track.duration).toBe('')
        expect(track.author).toBe('')
    })

    it.each([undefined, null])(
        'opens an album link, which has no owner (%s)',
        async (author) => {
            const album = Object.assign(page([]), { info: { author } })
            const innertube = { getPlaylist: async (_id: string) => album }
            const extractor = {
                innertube,
                // Reads the owner the way discord-player-youtubei does.
                handle: async () => {
                    const { info } = await innertube.getPlaylist('OLAK5uy_1')
                    const { name } = info.author as unknown as { name?: string }
                    return { playlist: name ?? 'UNKNOWN AUTHOR', tracks: [] }
                },
            } as unknown as BaseExtractor
            fillYoutubePlaylistDetails(extractor)

            const result = await extractor.handle('link', context)

            expect(result.playlist).toBe('UNKNOWN AUTHOR')
        },
    )

    it('keeps the owner of a playlist that has one', async () => {
        const owner = { name: 'Owner' }
        const owned = Object.assign(page([]), { info: { author: owner } })
        const innertube = { getPlaylist: async (_id: string) => owned }
        const extractor = {
            innertube,
            handle: jest.fn(),
        } as unknown as BaseExtractor
        fillYoutubePlaylistDetails(extractor)

        expect((await innertube.getPlaylist('PL1')).info.author).toBe(owner)
    })

    it('does nothing to an extractor without a YouTube session', async () => {
        const handle = jest.fn()
        const extractor = { handle } as unknown as BaseExtractor
        fillYoutubePlaylistDetails(extractor)
        expect(extractor.handle).toBe(handle)
    })
})
