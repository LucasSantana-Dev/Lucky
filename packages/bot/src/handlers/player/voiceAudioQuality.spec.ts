import { EventEmitter } from 'node:events'
import type { GuildQueue, Track } from 'discord-player'
import { telemetryLog } from '@lucky/shared/utils'
import { observeVoiceAudio } from './voiceAudioQuality'

jest.mock('@lucky/shared/utils', () => ({ telemetryLog: jest.fn() }))
jest.mock('./sourceAudioQuality', () => ({
    takeSourceAudioQuality: () => ({
        sourceCodec: 'opus',
        sourceBitrateKbps: 128,
        sourceSampleRateHz: 48000,
    }),
}))

function fixture() {
    const track = { id: '123' } as Track
    const read = jest.fn<Buffer | null, []>(() => Buffer.alloc(200))
    const resource = { read, silenceRemaining: -1 }
    const audioPlayer = Object.assign(new EventEmitter(), {
        state: { status: 'playing', resource },
    })
    const queue = {
        guild: { id: '456' },
        channel: { bitrate: 64000 },
        dispatcher: {
            audioResource: resource,
            audioPlayer,
            voiceConnection: { ping: { ws: 25 } },
        },
    } as unknown as GuildQueue
    observeVoiceAudio(queue, track, 'youtube')
    const change = (state: object) =>
        audioPlayer.emit('stateChange', audioPlayer.state, state)
    return { resource, read, change, audioPlayer, queue, track }
}

describe('voice audio quality', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.useFakeTimers()
    })
    afterEach(() => {
        jest.useRealTimers()
    })

    it('does not wrap the same resource twice', () => {
        const { queue, track, audioPlayer, change } = fixture()
        observeVoiceAudio(queue, track, 'youtube')
        expect(audioPlayer.listenerCount('stateChange')).toBe(1)
        change({ status: 'idle' })
    })

    it('correlates source selection with channel capacity and measured Opus rate', () => {
        const { resource, read, change, audioPlayer } = fixture()
        const packet = Buffer.alloc(100)
        read.mockReturnValueOnce(packet)
        expect(resource.read()).toBe(packet)
        jest.advanceTimersByTime(24)
        resource.read()
        change({ status: 'idle' })
        expect(telemetryLog).toHaveBeenCalledWith('audio_quality_start', {
            guildId: '456',
            trackId: '123',
            source: 'youtube',
            channelBitrateBps: '64000',
            sourceCodec: 'opus',
            sourceBitrateKbps: '128',
            sourceSampleRateHz: '48000',
        })
        expect(telemetryLog).toHaveBeenCalledWith('audio_quality_window', {
            guildId: '456',
            trackId: '123',
            opusFrames: '2',
            opusBitrateBps: '60000',
            missedFrames: '0',
            bufferStalls: '0',
            localReadJitterMs: '4',
            maxReadGapMs: '24',
            wsPingMs: '25',
            keepaliveMissing: 'unknown',
            keepaliveReceived: 'unknown',
            keepaliveSpacingDeviationMs: 'unknown',
            packetLossPct: 'unknown',
            networkJitterMs: 'unknown',
        })
        expect(resource.read).toBe(read)
        expect(audioPlayer.listenerCount('stateChange')).toBe(0)
    })

    it('counts consecutive empty reads as one stall, excluding pauses and silence padding', () => {
        const { resource, read, change } = fixture()
        read.mockReturnValueOnce(null).mockReturnValueOnce(null)
        resource.read()
        jest.advanceTimersByTime(20)
        resource.read()
        change({ status: 'paused', resource })
        jest.advanceTimersByTime(45000)
        change({ status: 'playing', resource })
        resource.read()
        resource.silenceRemaining = 1
        resource.read()
        change({ status: 'playing', resource: {} })
        expect(telemetryLog).toHaveBeenLastCalledWith(
            'audio_quality_window',
            expect.objectContaining({
                opusFrames: '1',
                missedFrames: '2',
                bufferStalls: '1',
                maxReadGapMs: '20',
            }),
        )
    })

    it('flushes and resets after 30 seconds of frames even if logging fails', () => {
        const { resource, change } = fixture()
        jest.mocked(telemetryLog).mockImplementationOnce(() => {
            throw new Error('sink failed')
        })
        for (let i = 0; i < 1500; i++) resource.read()
        resource.read()
        change({ status: 'idle' })
        expect(telemetryLog).toHaveBeenNthCalledWith(
            2,
            'audio_quality_window',
            expect.objectContaining({ opusFrames: '1500' }),
        )
        expect(telemetryLog).toHaveBeenLastCalledWith(
            'audio_quality_window',
            expect.objectContaining({ opusFrames: '1' }),
        )
    })
})
