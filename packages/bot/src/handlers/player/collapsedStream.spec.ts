import type { GuildQueue, Track } from 'discord-player'
import {
    COLLAPSED_STREAM_MAX_MS,
    isCollapsedStream,
    recoverCollapsedRequest,
    takeDisplacedAutoplayPick,
} from './collapsedStream'

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
    debugLog: jest.fn(),
    infoLog: jest.fn(),
    errorLog: jest.fn(),
}))

jest.mock('./streamRecovery', () => ({
    recoverFromStreamExtractionError: jest.fn(),
}))

function track(title: string, extra: Partial<Track> = {}): Track {
    return {
        title,
        url: `https://example.com/${title}`,
        durationMS: 200_000,
        ...extra,
    } as unknown as Track
}

function autoplayPick(title: string): Track {
    return track(title, {
        metadata: { isAutoplay: true },
    } as unknown as Partial<Track>)
}

function queueWith(current: Track | null) {
    const inserted: { track: Track; index: number }[] = []
    const queue = {
        guild: { id: 'guild-1' },
        currentTrack: current,
        insertTrack: jest.fn((t: Track, index: number) =>
            inserted.push({ track: t, index }),
        ),
        node: { skip: jest.fn() },
    }
    return { queue: queue as unknown as GuildQueue, raw: queue, inserted }
}

describe('isCollapsedStream', () => {
    const start = 1_000_000

    it('flags a long song that ended about 100 ms after it started', () => {
        expect(isCollapsedStream(track('a'), start, start + 100)).toBe(true)
    })

    it('does not flag a song that played past the window', () => {
        expect(
            isCollapsedStream(
                track('a'),
                start,
                start + COLLAPSED_STREAM_MAX_MS,
            ),
        ).toBe(false)
    })

    it('does not flag a short clip or a track with no start time', () => {
        expect(
            isCollapsedStream(
                track('jingle', { durationMS: 8_000 }),
                start,
                start + 100,
            ),
        ).toBe(false)
        expect(isCollapsedStream(track('a'), undefined, start)).toBe(false)
        expect(isCollapsedStream(undefined, start, start + 100)).toBe(false)
    })
})

describe('recoverCollapsedRequest', () => {
    it('plays the recovered request before the autoplay pick that started in its place', async () => {
        const request = track('Por Amor')
        const replacement = track('Por Amor (YouTube)')
        const pick = autoplayPick('Não Pegue Esse Avião')
        const { queue, raw, inserted } = queueWith(pick)
        const recover = jest.fn(async () => replacement)

        await recoverCollapsedRequest(queue, request, { recover })

        expect(recover).toHaveBeenCalledWith(queue, request)
        expect(inserted).toEqual([{ track: pick, index: 1 }])
        expect(raw.node.skip).toHaveBeenCalledTimes(1)
        // The skip that follows is not a listener's rejection.
        expect(takeDisplacedAutoplayPick(pick)).toBe(true)
        expect(takeDisplacedAutoplayPick(pick)).toBe(false)
    })

    it('leaves a requested song that is playing alone', async () => {
        const other = track('Someone else asked')
        const { queue, raw } = queueWith(other)

        await recoverCollapsedRequest(queue, track('x'), {
            recover: async () => track('x2'),
        })

        expect(raw.node.skip).not.toHaveBeenCalled()
        expect(raw.insertTrack).not.toHaveBeenCalled()
    })

    it('does nothing more when the replacement itself started (queue had ended)', async () => {
        const replacement = track('x2')
        const { queue, raw } = queueWith(replacement)

        await recoverCollapsedRequest(queue, track('x'), {
            recover: async () => replacement,
        })

        expect(raw.node.skip).not.toHaveBeenCalled()
    })

    it('does not skip when no replacement was found or the search threw', async () => {
        const pick = autoplayPick('pick')
        const { queue, raw } = queueWith(pick)

        await recoverCollapsedRequest(queue, track('x'), {
            recover: async () => null,
        })
        await recoverCollapsedRequest(queue, track('x'), {
            recover: async () => {
                throw new Error('YouTube search failed')
            },
        })

        expect(raw.node.skip).not.toHaveBeenCalled()
        expect(takeDisplacedAutoplayPick(pick)).toBe(false)
    })
})
