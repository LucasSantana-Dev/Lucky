import { partial } from '../../../tests/utils/partial.js'
import {
    COVER_MAX_BYTES,
    fetchCover,
    fetchCovers,
    resolveCoverUrl,
    sanitizeCardText,
} from '@lucky/shared/services/render/recapCovers'

type AnyFn = (...args: any[]) => any

const JPEG_MAGIC = [0xff, 0xd8, 0xff]
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function imageResponse(
    bytes: Uint8Array | number,
    headers: Record<string, string> = { 'content-type': 'image/jpeg' },
    status = 200,
): Response {
    const body =
        typeof bytes === 'number'
            ? Uint8Array.from({ length: bytes }, (_, i) => JPEG_MAGIC[i] ?? 1)
            : bytes
    return new Response(partial(body), { status, headers })
}

describe('sanitizeCardText', () => {
    it('strips invisible and control characters', () => {
        const dirty = 'a​b‏c⁠d⁤e﻿f؜g͏h\u0000i\u0085j\u007Fk\nl'
        expect(sanitizeCardText(dirty)).toBe('abcdefghijkl')
    })

    it('strips bidi embeddings, overrides and isolates', () => {
        expect(
            sanitizeCardText('a\u202Eb\u202Ac\u202Dd\u2066e\u2069f\u2067g'),
        ).toBe('abcdefg')
    })

    it('drops lone surrogates but keeps real pairs', () => {
        expect(sanitizeCardText('a\uD800b\uDC00c😀')).toBe('abc😀')
    })

    it('cuts to 200 code points without splitting a surrogate pair', () => {
        const out = sanitizeCardText('😀'.repeat(300))
        expect(Array.from(out)).toHaveLength(200)
        expect(out.endsWith('😀')).toBe(true)
    })
})

describe('resolveCoverUrl allowlist', () => {
    it.each([
        'https://i.scdn.co/image/abc',
        'https://mosaic.scdn.co/640/x',
        'https://image-cdn-ak.spotifycdn.com/image/x',
        'https://image-cdn-fa.spotifycdn.com/image/x',
        'https://i1.sndcdn.com/artworks-x.jpg',
        'https://i3.sndcdn.com/artworks-x.jpg',
        'https://i9.sndcdn.com./artworks-x.jpg',
        'https://is1-ssl.mzstatic.com/image/thumb/x.jpg',
        'https://I.SCDN.CO./image/abc',
        'https://e-cdns-images.dzcdn.net/images/cover/x/500x500.jpg',
    ])('accepts %s', (url) => {
        expect(resolveCoverUrl(url)).not.toBeNull()
    })

    it('asks Deezer for the 250px cover first, under the 64 KB cap', () => {
        const hash = '0123456789abcdef0123456789abcdef'
        expect(
            resolveCoverUrl(
                `https://cdn-images.dzcdn.net/images/cover/${hash}/500x500-000000-80-0-0.jpg`,
            )?.href,
        ).toBe(
            `https://cdn-images.dzcdn.net/images/cover/${hash}/250x250-000000-80-0-0.jpg`,
        )
    })

    it.each([
        ['http scheme', 'http://i.scdn.co/image/abc'],
        ['evil host', 'https://evil.example/x.jpg'],
        ['suffix trick', 'https://i.scdn.co.evil.example/x'],
        ['prefix trick', 'https://evil-i.scdn.co/x'],
        ['sndcdn shard i10', 'https://i10.sndcdn.com/x'],
        ['sndcdn shard i0', 'https://i0.sndcdn.com/x'],
        ['sndcdn prefix xi1', 'https://xi1.sndcdn.com/x'],
        ['sndcdn suffix trick', 'https://i1.sndcdn.com.evil.com/x'],
        ['bare mzstatic', 'https://mzstatic.com/x'],
        ['other dzcdn host', 'https://evil.dzcdn.net/x.jpg'],
        ['credentials', 'https://user:pw@i.scdn.co/x'],
        ['userinfo host trick', 'https://i.scdn.co@evil.example/x'],
        ['custom port', 'https://i.scdn.co:8443/x'],
        ['IPv4 literal', 'https://127.0.0.1/x'],
        ['IPv4 integer form', 'https://2130706433/x'],
        ['IPv6 literal', 'https://[::1]/x'],
        ['file scheme', 'file:///etc/passwd'],
        ['garbage', 'not a url'],
        ['empty', ''],
    ])('rejects %s', (_, url) => {
        expect(resolveCoverUrl(url)).toBeNull()
    })

    it('rejects null and undefined', () => {
        expect(resolveCoverUrl(null)).toBeNull()
        expect(resolveCoverUrl(undefined)).toBeNull()
    })

    it.each([
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg?sqp=abc',
        'https://img.youtube.com/vi/dQw4w9WgXcQ/0.jpg',
    ])('rewrites YouTube %s to mqdefault', (url) => {
        const host = new URL(url).host
        expect(resolveCoverUrl(url)?.toString()).toBe(
            `https://${host}/vi/dQw4w9WgXcQ/mqdefault.jpg`,
        )
    })

    it('rejects a YouTube host path that is not a video thumbnail', () => {
        expect(resolveCoverUrl('https://i.ytimg.com/other/x.jpg')).toBeNull()
    })
})

describe('fetchCover', () => {
    const URL_OK = 'https://i.scdn.co/image/abc'

    it('returns base64 and fetches with redirect: error and a signal', async () => {
        const fetchFn = jest
            .fn()
            .mockResolvedValue(
                imageResponse(Uint8Array.from([0xff, 0xd8, 0xff, 7])),
            )
        const out = await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch })

        expect(out).toBe(Buffer.from([0xff, 0xd8, 0xff, 7]).toString('base64'))
        const init = fetchFn.mock.calls[0][1]
        expect(init.redirect).toBe('error')
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('accepts png', async () => {
        const fetchFn = jest.fn().mockResolvedValue(
            imageResponse(Uint8Array.from([...PNG_MAGIC, 1]), {
                'content-type': 'image/png; charset=x',
            }),
        )
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).not.toBeNull()
    })

    it('does not fetch a disallowed URL', async () => {
        const fetchFn = jest.fn()
        expect(
            await fetchCover('http://i.scdn.co/x', {
                fetch: fetchFn as typeof fetch,
            }),
        ).toBeNull()
        expect(
            await fetchCover('https://evil.example/x', {
                fetch: fetchFn as typeof fetch,
            }),
        ).toBeNull()
        expect(fetchFn).not.toHaveBeenCalled()
    })

    it('rewrites the YouTube URL it actually requests', async () => {
        const fetchFn = jest.fn().mockResolvedValue(imageResponse(4))
        await fetchCover('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', {
            fetch: fetchFn as typeof fetch,
        })
        expect(fetchFn.mock.calls[0][0]).toBe(
            'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        )
    })

    const SPOTIFY_ID = '3ae37012328d915fa24e4a39'
    const spotify = (size: string) =>
        `https://i.scdn.co/image/ab67616d${size}${SPOTIFY_ID}`

    it('requests the 300px Spotify album cover, not the 640px one', async () => {
        const fetchFn = jest.fn().mockResolvedValue(imageResponse(4))
        await fetchCover(spotify('0000b273'), {
            fetch: fetchFn as typeof fetch,
        })
        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            spotify('00001e02'),
        ])
    })

    it('falls back to the 64px Spotify cover when the 300px one is too big', async () => {
        const fetchFn = jest
            .fn()
            .mockResolvedValueOnce(imageResponse(COVER_MAX_BYTES + 1))
            .mockResolvedValueOnce(imageResponse(4))
        const out = await fetchCover(spotify('0000b273'), {
            fetch: fetchFn as typeof fetch,
        })
        expect(out).not.toBeNull()
        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            spotify('00001e02'),
            spotify('00004851'),
        ])
    })

    it('requests the 320px Spotify artist photo, then the 160px one', async () => {
        const photo = (size: string) =>
            `https://i.scdn.co/image/ab6761610000${size}${SPOTIFY_ID}`
        const fetchFn = jest
            .fn()
            .mockResolvedValueOnce(imageResponse(COVER_MAX_BYTES + 1))
            .mockResolvedValueOnce(imageResponse(4))
        await fetchCover(photo('e5eb'), { fetch: fetchFn as typeof fetch })
        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            photo('5174'),
            photo('f178'),
        ])
    })

    it('does not retry a non-Spotify cover', async () => {
        const fetchFn = jest
            .fn()
            .mockResolvedValue(imageResponse(COVER_MAX_BYTES + 1))
        expect(
            await fetchCover('https://i1.sndcdn.com/artworks-x.jpg', {
                fetch: fetchFn as typeof fetch,
            }),
        ).toBeNull()
        expect(fetchFn).toHaveBeenCalledTimes(1)
    })

    it('resizes a Spotify cover on a trailing-dot host', async () => {
        const fetchFn = jest.fn().mockResolvedValue(imageResponse(4))
        await fetchCover(
            `https://i.scdn.co./image/ab67616d0000b273${SPOTIFY_ID}`,
            { fetch: fetchFn as typeof fetch },
        )
        expect(fetchFn.mock.calls.map((c) => c[0])).toEqual([
            spotify('00001e02'),
        ])
    })

    it('does not try the 64px Spotify cover after a timeout', async () => {
        jest.useFakeTimers()
        try {
            const fetchFn = jest.fn(
                (_url: string, init: RequestInit) =>
                    new Promise((_, reject) => {
                        init.signal?.addEventListener('abort', () =>
                            reject(init.signal?.reason),
                        )
                    }),
            )
            const pending = fetchCover(spotify('0000b273'), {
                fetch: fetchFn as typeof fetch,
            })
            await jest.advanceTimersByTimeAsync(3200)
            expect(await pending).toBeNull()
            expect(fetchFn).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('treats a redirect (fetch rejection) as no cover', async () => {
        const fetchFn = jest.fn().mockRejectedValue(new TypeError('redirect'))
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
    })

    it.each([
        ['text/html', { 'content-type': 'text/html' }],
        ['image/svg+xml', { 'content-type': 'image/svg+xml' }],
        ['image/webp', { 'content-type': 'image/webp' }],
        ['missing type', {}],
    ])('rejects content-type %s', async (_, headers) => {
        const fetchFn = jest.fn().mockResolvedValue(imageResponse(4, headers))
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
    })

    it('rejects a non-2xx response', async () => {
        const fetchFn = jest
            .fn()
            .mockResolvedValue(
                imageResponse(4, { 'content-type': 'image/jpeg' }, 404),
            )
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
    })

    it('accepts a PNG by its magic bytes', async () => {
        const png = Uint8Array.from([...PNG_MAGIC, 1, 2])
        const fetchFn = jest
            .fn()
            .mockResolvedValue(
                imageResponse(png, { 'content-type': 'image/png' }),
            )
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBe(Buffer.from(png).toString('base64'))
    })

    it.each([
        ['html body labelled jpeg', Uint8Array.from(Buffer.from('<html>'))],
        ['truncated jpeg magic', Uint8Array.from([0xff, 0xd8, 0x00])],
        ['partial png magic', Uint8Array.from([0x89, 0x50, 0x4e, 0x47])],
        ['empty body', new Uint8Array(0)],
    ])('rejects %s despite an image content-type', async (_, bytes) => {
        const fetchFn = jest.fn().mockResolvedValue(imageResponse(bytes))
        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
    })

    it('accepts exactly 64 KB and rejects one byte more', async () => {
        const ok = jest.fn().mockResolvedValue(imageResponse(COVER_MAX_BYTES))
        expect(
            await fetchCover(URL_OK, { fetch: ok as typeof fetch }),
        ).not.toBeNull()
        const big = jest
            .fn()
            .mockResolvedValue(imageResponse(COVER_MAX_BYTES + 1))
        expect(
            await fetchCover(URL_OK, { fetch: big as typeof fetch }),
        ).toBeNull()
    })

    it('aborts a stream that exceeds the cap without a content-length', async () => {
        let cancelled = false
        let sent = 0
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                sent += 16 * 1024
                controller.enqueue(new Uint8Array(16 * 1024))
            },
            cancel() {
                cancelled = true
            },
        })
        const fetchFn = jest.fn().mockResolvedValue(
            new Response(stream, {
                headers: { 'content-type': 'image/jpeg' },
            }),
        )

        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
        expect(cancelled).toBe(true)
        expect(sent).toBeLessThan(COVER_MAX_BYTES * 3)
    })

    function spiedResponse(init: ResponseInit) {
        const response = new Response(new Uint8Array(8), init)
        const getReader = jest.spyOn(response.body!, 'getReader')
        const cancel = jest.spyOn(response.body!, 'cancel')
        return { response, getReader, cancel }
    }

    it('rejects an oversized declared content-length without reading, releasing the body', async () => {
        const { response, getReader, cancel } = spiedResponse({
            headers: {
                'content-type': 'image/jpeg',
                'content-length': String(COVER_MAX_BYTES + 1),
            },
        })
        const fetchFn = jest.fn().mockResolvedValue(response)

        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
        expect(getReader).not.toHaveBeenCalled()
        expect(cancel).toHaveBeenCalledTimes(1)
    })

    it.each([
        [
            'a non-2xx status',
            { status: 404, headers: { 'content-type': 'image/jpeg' } },
        ],
        ['a wrong content-type', { headers: { 'content-type': 'text/html' } }],
    ])('releases the body on %s without reading it', async (_, init) => {
        const { response, getReader, cancel } = spiedResponse(init)
        const fetchFn = jest.fn().mockResolvedValue(response)

        expect(
            await fetchCover(URL_OK, { fetch: fetchFn as typeof fetch }),
        ).toBeNull()
        expect(getReader).not.toHaveBeenCalled()
        expect(cancel).toHaveBeenCalledTimes(1)
    })

    it('gives up on a hung request after the per-image timeout', async () => {
        jest.useFakeTimers()
        try {
            const fetchFn = jest.fn(
                (_url: string, init: RequestInit) =>
                    new Promise((_, reject) => {
                        init.signal?.addEventListener('abort', () =>
                            reject(init.signal?.reason),
                        )
                    }),
            )
            const pending = fetchCover(URL_OK, {
                fetch: fetchFn as typeof fetch,
            })
            await jest.advanceTimersByTimeAsync(1600)
            expect(await pending).toBeNull()
        } finally {
            jest.useRealTimers()
        }
    })
})

describe('fetchCovers', () => {
    it('keeps order, nulls failures and caps concurrency at 5', async () => {
        let inFlight = 0
        let peak = 0
        const fetchFn = jest.fn(async (url: string) => {
            inFlight++
            peak = Math.max(peak, inFlight)
            await new Promise((r) => setTimeout(r, 5))
            inFlight--
            return url.endsWith('/bad')
                ? imageResponse(4, { 'content-type': 'text/html' })
                : imageResponse(Uint8Array.from([0xff, 0xd8, 0xff, url.length]))
        })
        const urls = Array.from({ length: 12 }, (_, i) =>
            i === 3
                ? 'https://i.scdn.co/image/bad'
                : `https://i.scdn.co/image/${i}`,
        )
        urls[7] = null as unknown as string

        const out = await fetchCovers(urls, { fetch: fetchFn as typeof fetch })

        expect(out).toHaveLength(12)
        expect(out[3]).toBeNull()
        expect(out[7]).toBeNull()
        expect(out[0]).toBe(
            Buffer.from([0xff, 0xd8, 0xff, urls[0].length]).toString('base64'),
        )
        expect(peak).toBeLessThanOrEqual(5)
        expect(peak).toBeGreaterThan(1)
    })

    it('stops when the whole phase runs out of time', async () => {
        const fetchFn = jest.fn(
            (_url: string, init: RequestInit) =>
                new Promise((_, reject) => {
                    init.signal?.addEventListener('abort', () =>
                        reject(init.signal?.reason),
                    )
                }),
        )
        const urls = Array.from(
            { length: 20 },
            (_, i) => `https://i.scdn.co/image/${i}`,
        )

        const stats = { timedOut: 0, skipped: 0 }
        const out = await fetchCovers(urls, {
            fetch: fetchFn as typeof fetch,
            phaseTimeoutMs: 30,
            stats,
        })

        expect(out.every((c) => c === null)).toBe(true)
        expect(fetchFn.mock.calls.length).toBeLessThan(urls.length)
        // Every started fetch timed out; the rest were never requested.
        expect(stats.timedOut).toBe(fetchFn.mock.calls.length)
        expect(stats.skipped).toBe(urls.length - fetchFn.mock.calls.length)
    })

    it('does not count a CDN failure as a timeout', async () => {
        const fetchFn = jest.fn(async () =>
            imageResponse(4, { 'content-type': 'text/html' }),
        )
        const stats = { timedOut: 0, skipped: 0 }

        await fetchCovers(['https://i.scdn.co/image/x'], {
            fetch: fetchFn as unknown as typeof fetch,
            stats,
        })

        expect(stats).toEqual({ timedOut: 0, skipped: 0 })
    })
})
