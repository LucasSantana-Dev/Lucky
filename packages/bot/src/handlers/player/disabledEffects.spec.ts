import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import {
    StreamDispatcher,
    StreamType,
    type CreateStreamOps,
    type GuildQueue,
} from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import { respectDisabledEffects } from './disabledEffects'

// Exercise discord-player's own dispatcher and filters without a voice connection.
async function createStream(overrides: Partial<CreateStreamOps> = {}) {
    const queue = partial<GuildQueue>({ canIntercept: () => false })
    const dispatcher = new StreamDispatcher(
        partial(Object.assign(new EventEmitter(), { subscribe: jest.fn() })),
        partial({}),
        queue,
    )
    const dispatcherConfig: CreateStreamOps = {
        data: partial({}),
        type: StreamType.Raw,
        disableCompressor: true,
        disableReverb: true,
        disableSeeker: true,
        seeker: { seekTarget: null, totalDuration: 120_000 },
        eq: [{ band: 0, gain: 0.125 }],
        volume: 50,
        ...overrides,
    }
    const done = jest.fn()
    respectDisabledEffects(
        queue,
        dispatcherConfig.data,
        { dispatcherConfig, playerConfig: {} },
        done,
    )
    const src = new PassThrough()
    const resource = await dispatcher.createStream(src, dispatcherConfig)
    const { compressor, reverb, equalizer, volume } = dispatcher.dsp
    const ended = once(resource.playStream, 'end')
    const frames = jest.fn()
    resource.playStream.on('data', frames)
    src.end(Buffer.alloc(960 * 2 * 2))
    await ended
    return { compressor, reverb, equalizer, volume, done, frames }
}

it('omits disabled effects on a fresh queue and retains EQ and volume', async () => {
    const dsp = await createStream()
    expect(dsp.done).toHaveBeenCalledTimes(1)
    expect(dsp.frames).toHaveBeenCalledTimes(1)
    expect(dsp.compressor).toBeNull()
    expect(dsp.reverb).toBeNull()
    expect(dsp.equalizer?.getEQ()[0].gain).toBe(0.125)
    expect(dsp.volume?.volume).toBe(50)
})

it('keeps requested compression while omitting disabled reverb', async () => {
    const dsp = await createStream({
        disableCompressor: false,
        compressor: {
            threshold: -12,
            ratio: 2,
            attack: 10,
            release: 60,
            makeupGain: 0,
            kneeWidth: 3,
        },
    })
    expect(dsp.compressor?.getParameters().threshold).toBe(-12)
    expect(dsp.reverb).toBeNull()
})

it('keeps requested reverb while omitting disabled compression', async () => {
    const dsp = await createStream({
        disableReverb: false,
        reverb: { roomSize: 0.4, damping: 0.5, wetLevel: 0.1, dryLevel: 0.9 },
    })
    expect(dsp.reverb?.getParameters().wetLevel).toBe(0.1)
    expect(dsp.compressor).toBeNull()
})
