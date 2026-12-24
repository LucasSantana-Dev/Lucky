import { readFile } from 'node:fs/promises'
import { Track } from 'discord-player'
import type { Player } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import {
    captureSourceAudioQuality,
    fillUnknownDuration,
    takeSourceAudioQuality,
} from './sourceAudioQuality'

jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }))
jest.mock('@lucky/shared/utils', () => ({ infoLog: jest.fn() }))

const mockReadFile = jest.mocked(readFile)

function linkTrack(over: Partial<{ duration: string; live: boolean }> = {}) {
    return new Track(partial<Player>({}), {
        title: 'Song',
        url: 'https://www.youtube.com/watch?v=yW-4FLqivDU',
        duration: '00:00',
        ...over,
    })
}

async function streamed(line: string): Promise<object> {
    mockReadFile.mockResolvedValue(line)
    const stream = {}
    await captureSourceAudioQuality(stream, 'dir')
    return stream
}

describe('fillUnknownDuration', () => {
    it('takes the length from yt-dlp when the track has none', async () => {
        const track = linkTrack()
        expect(track.durationMS).toBe(0)

        await fillUnknownDuration(track, await streamed('opus|128|48000|213\n'))

        expect(track.durationMS).toBe(213_000)
        expect(track.duration).toBe('03:33')
    })

    it('waits for a line that is still being read', async () => {
        let answer: (line: string) => void = () => undefined
        mockReadFile.mockReturnValue(
            new Promise<string>((resolve) => {
                answer = resolve
            }),
        )
        const stream = {}
        void captureSourceAudioQuality(stream, 'dir')
        const track = linkTrack()
        const filled = fillUnknownDuration(track, stream)
        answer('opus|128|48000|60')
        await filled

        expect(track.durationMS).toBe(60_000)
    })

    it('keeps a length the track already has', async () => {
        const track = linkTrack({ duration: '2:00' })
        await fillUnknownDuration(track, await streamed('opus|128|48000|213'))
        expect(track.durationMS).toBe(120_000)
    })

    it('leaves a live stream without a length', async () => {
        const track = linkTrack({ live: true })
        await fillUnknownDuration(track, await streamed('opus|128|48000|213'))
        expect(track.durationMS).toBe(0)
    })

    it.each(['opus|128|48000|NA', 'opus|128|48000'])(
        'leaves the track alone when yt-dlp has no length: %s',
        async (line) => {
            const track = linkTrack()
            await fillUnknownDuration(track, await streamed(line))
            expect(track.durationMS).toBe(0)
        },
    )

    it('ignores a stream that did not come from yt-dlp', async () => {
        const track = linkTrack()
        await fillUnknownDuration(track, {})
        expect(track.durationMS).toBe(0)
    })

    it('does not add the length to the reported audio format', async () => {
        const stream = await streamed('opus|128|48000|213')
        expect(takeSourceAudioQuality(stream)).toEqual({
            sourceCodec: 'opus',
            sourceBitrateKbps: 128,
            sourceSampleRateHz: 48_000,
        })
    })
})
