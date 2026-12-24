const mockSearch = jest.fn()
const mockGetInnertube = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    errorLog: jest.fn(),
}))
jest.mock('discord-player-youtubei', () => ({
    getInnertube: (...args: unknown[]) => mockGetInnertube(...args),
}))

import { renewYoutubeSession, searchYoutubeiCandidates } from './youtubeiSearch'

const tube = { search: (...args: unknown[]) => mockSearch(...args) }
const text = (value: string) => ({ toString: () => value })

describe('youtubeiSearch', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.HOSTED_YOUTUBE_ENABLED
        mockGetInnertube.mockResolvedValue(tube)
    })

    afterEach(() => {
        if (originalEnv === undefined) delete process.env.HOSTED_YOUTUBE_ENABLED
        else process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
    })

    it('maps search results to candidates, skipping non-video nodes', async () => {
        mockSearch.mockResolvedValue({
            videos: [
                { type: 'ShortsLockupView' },
                {
                    video_id: 'v1',
                    title: text('Song (Official Audio)'),
                    author: { name: 'Artist - Topic' },
                    duration: { seconds: 201 },
                },
                { video_id: 'v2', title: text('Live') },
            ],
        })

        await expect(searchYoutubeiCandidates('song artist')).resolves.toEqual([
            {
                id: 'v1',
                title: 'Song (Official Audio)',
                channel: 'Artist - Topic',
                durationSec: 201,
            },
            { id: 'v2', title: 'Live', channel: '', durationSec: null },
        ])
        expect(mockSearch).toHaveBeenCalledWith('song artist', {
            type: 'video',
        })
    })

    it('caps the candidate list at the limit', async () => {
        mockSearch.mockResolvedValue({
            videos: ['a', 'b', 'c'].map((id) => ({
                video_id: id,
                title: text(id),
            })),
        })

        const result = await searchYoutubeiCandidates('q', 2)
        expect(result.map((c) => c.id)).toEqual(['a', 'b'])
    })

    it('rejects an empty query', async () => {
        await expect(searchYoutubeiCandidates('  ')).rejects.toThrow(
            'empty query',
        )
    })

    it('never loads youtubei with HOSTED_YOUTUBE_ENABLED off', async () => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'false'

        await expect(searchYoutubeiCandidates('q')).rejects.toThrow(
            'HOSTED_YOUTUBE_ENABLED',
        )
        expect(mockGetInnertube).not.toHaveBeenCalled()
    })

    it('becomes a new visitor and keeps the same client', async () => {
        class Tube {
            static readonly create = jest.fn(async () => {
                const fresh = new Tube()
                fresh.session = {
                    context: { visitor: 'new' },
                    user_agent: 'new browser',
                }
                return fresh
            })
            session = {
                context: { visitor: 'blocked' },
                user_agent: 'old browser',
            }
        }
        const shared = new Tube()
        mockGetInnertube.mockResolvedValue(shared)

        await renewYoutubeSession()

        expect(shared.session).toEqual({
            context: { visitor: 'new' },
            user_agent: 'new browser',
        })
        // The player script is 2 MB and a search does not use it.
        expect(Tube.create).toHaveBeenCalledWith({ retrieve_player: false })
    })
})
