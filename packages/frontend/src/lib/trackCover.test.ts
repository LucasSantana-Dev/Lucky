import { describe, expect, it } from 'vitest'
import { trackCoverCandidates, youtubeVideoId } from './trackCover'

describe('youtubeVideoId', () => {
    it.each([
        ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
        ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x', 'dQw4w9WgXcQ'],
        ['https://youtu.be/dQw4w9WgXcQ?t=3', 'dQw4w9WgXcQ'],
        ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
        ['https://open.spotify.com/track/abc', null],
        ['https://www.youtube.com/watch?v=bad"id', null],
        ['not a url', null],
        [undefined, null],
    ])('%s -> %s', (url, expected) => {
        expect(youtubeVideoId(url)).toBe(expected)
    })
})

describe('trackCoverCandidates', () => {
    it('tries the saved art first, then the YouTube frame', () => {
        expect(
            trackCoverCandidates(
                'https://i.scdn.co/image/abc',
                'https://youtu.be/dQw4w9WgXcQ',
            ),
        ).toEqual([
            'https://i.scdn.co/image/abc',
            'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        ])
    })

    it('falls back to the YouTube frame when no art was saved', () => {
        expect(
            trackCoverCandidates(null, 'https://youtu.be/dQw4w9WgXcQ'),
        ).toEqual(['https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg'])
    })

    it('drops art that is not https and returns nothing without a source', () => {
        expect(
            trackCoverCandidates(
                'javascript:alert(1)',
                'https://open.spotify.com/track/x',
            ),
        ).toEqual([])
        expect(trackCoverCandidates('http://x.test/a.jpg', null)).toEqual([])
    })
})
