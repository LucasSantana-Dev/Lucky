import { describe, expect, it } from '@jest/globals'
import {
    CATALOG_TTL_SECONDS,
    SEARCH_TTL_SECONDS,
    deserializeEntry,
    serializeEntry,
    spotifyCacheKey,
    spotifyCacheTtlSeconds,
} from './spotifyResponseCache'

const API = 'https://api.spotify.com'
const ID = '4uLU6hMCjMI75M1A2tKUQC'
const key = (path: string, init?: RequestInit) =>
    spotifyCacheKey(new URL(API + path), API + path, init)

describe('spotifyCacheTtlSeconds', () => {
    it('keeps searches for hours and catalog objects for a day', () => {
        expect(spotifyCacheTtlSeconds(new URL(`${API}/v1/search/?q=a`))).toBe(
            SEARCH_TTL_SECONDS,
        )
        for (const path of [
            `/v1/tracks/${ID}`,
            `/v1/artists/${ID}/top-tracks`,
            `/v1/albums/${ID}/tracks`,
            `/v1/artists?ids=${ID}`,
        ]) {
            expect(spotifyCacheTtlSeconds(new URL(API + path))).toBe(
                CATALOG_TTL_SECONDS,
            )
        }
    })

    it('never keeps user data or answers shaped by a user token', () => {
        expect(spotifyCacheTtlSeconds(new URL(`${API}/v1/me/top/tracks`))).toBe(
            null,
        )
        expect(
            spotifyCacheTtlSeconds(
                new URL(`${API}/v1/search?q=a&market=from_token`),
            ),
        ).toBe(null)
        expect(
            spotifyCacheTtlSeconds(new URL(`${API}/v1/playlists/${ID}`)),
        ).toBe(null)
    })
})

describe('spotifyCacheKey', () => {
    it('folds case, spacing and parameter order of a search', () => {
        expect(
            key('/v1/search?q=Daft%20Punk%20%20One&type=track&limit=10'),
        ).toBe(key('/v1/search/?limit=10&type=track&q=daft%20punk%20one'))
        expect(key('/v1/search?q=a&type=track')).not.toBe(
            key('/v1/search?q=a&type=album'),
        )
    })

    it('keeps an encoded & inside the search text apart from a parameter', () => {
        expect(key('/v1/search?q=a%26type%3Dalbum&type=track')).not.toBe(
            key('/v1/search?q=a&type=album&type=track'),
        )
    })

    it('skips anything but GET', () => {
        expect(key('/v1/search?q=a', { method: 'POST' })).toBe(null)
    })
})

describe('serialized entries', () => {
    it('round-trip without available_markets', () => {
        const raw = serializeEntry({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ id: 'x', available_markets: ['BR', 'US'] }),
        })
        expect(raw).not.toBeNull()
        expect(deserializeEntry(raw)).toEqual({
            status: 200,
            contentType: 'application/json',
            body: '{"id":"x"}',
        })
    })

    it('refuses an entry too big to keep and reads junk as a miss', () => {
        const noise = Array.from({ length: 80_000 }, () =>
            Math.random().toString(36).slice(2),
        ).join('')
        expect(
            serializeEntry({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ noise }),
            }),
        ).toBeNull()
        expect(deserializeEntry('200000')).toBeNull()
        expect(deserializeEntry('{"t":"x","z":"not gzip"}')).toBeNull()
    })
})
