import type { GuildQueue, Track } from 'discord-player'
import { telemetryLog } from '@lucky/shared/utils'
import { takeSourceAudioQuality } from './sourceAudioQuality'
import { observeKeepalive } from './voiceKeepalive'

const observed = new WeakSet<object>()
const field = (value: number | string | null | undefined) =>
    String(value ?? 'unknown')
const frameMs = 20 // discord-voip advances playbackDuration by 20 per Opus packet
const windowFrames = 30_000 / frameMs

function emptyWindow() {
    return {
        bytes: 0,
        frames: 0,
        misses: 0,
        stalls: 0,
        gaps: 0,
        deviation: 0,
        longest: 0,
    }
}

export function observeVoiceAudio(
    queue: GuildQueue,
    track: Track,
    source: string,
    trigger?: 'filters',
) {
    try {
        const dispatcher = queue.dispatcher
        const resource = dispatcher?.audioResource
        if (resource && observed.has(resource)) return
        const ids = { guildId: queue.guild.id, trackId: track.id }
        const quality = takeSourceAudioQuality(track)
        telemetryLog('audio_quality_start', {
            ...ids,
            source,
            ...(trigger && { trigger }),
            channelBitrateBps: field(queue.channel?.bitrate),
            sourceCodec: field(quality.sourceCodec),
            sourceBitrateKbps: field(quality.sourceBitrateKbps),
            sourceSampleRateHz: field(quality.sourceSampleRateHz),
        })
        if (!dispatcher || !resource) return
        const { audioPlayer, voiceConnection } = dispatcher
        const state = audioPlayer.state
        if (!('resource' in state) || state.resource !== resource) return
        const original = resource.read
        let window = emptyWindow()
        let previous: number | undefined
        let stalled = false
        let keepalive: ReturnType<typeof observeKeepalive> | undefined

        const flush = () => {
            const { frames, bytes, misses, stalls, gaps, deviation, longest } =
                window
            window = emptyWindow()
            if (!frames && !misses) return
            try {
                telemetryLog('audio_quality_window', {
                    ...ids,
                    ...keepalive?.flush(),
                    opusBitrateBps: field(
                        frames
                            ? Math.round((bytes * 8000) / (frames * frameMs))
                            : null,
                    ),
                    opusFrames: field(frames),
                    missedFrames: field(misses),
                    bufferStalls: field(stalls),
                    localReadJitterMs: field(
                        gaps
                            ? Math.round((100 * deviation) / gaps) / 100
                            : null,
                    ),
                    maxReadGapMs: field(gaps ? Math.round(longest) : null),
                    wsPingMs: field(voiceConnection?.ping?.ws),
                    packetLossPct: 'unknown',
                    networkJitterMs: 'unknown',
                })
            } catch {
                // A failed sink must never interrupt the voice player's packet loop.
            }
        }

        // Observe the player's existing read. A data listener would consume audio.
        // discord-voip substitutes silence for null and appends padding at EOF.
        const read = () => {
            const packet = original.call(resource)
            if (resource.silenceRemaining >= 0) return packet
            const now = performance.now()
            if (previous !== undefined) {
                const gap = now - previous
                window.gaps++
                window.longest = Math.max(window.longest, gap)
                window.deviation += Math.abs(gap - frameMs)
            }
            previous = now
            if (packet) {
                window.bytes += packet.length
                window.frames++
            } else {
                window.misses++
                if (!stalled) window.stalls++
            }
            stalled = !packet
            if (window.frames + window.misses >= windowFrames) flush()
            return packet
        }
        type State = typeof audioPlayer.state
        const onChange = (_old: State, next: State) => {
            previous = undefined
            stalled = false
            if ('resource' in next && next.resource === resource) return
            audioPlayer.off('stateChange', onChange)
            if (resource.read === read) resource.read = original
            observed.delete(resource)
            flush()
            keepalive?.stop()
        }
        audioPlayer.on('stateChange', onChange)
        try {
            resource.read = read
            observed.add(resource)
            keepalive = observeKeepalive(voiceConnection)
        } catch {
            audioPlayer.off('stateChange', onChange)
            if (resource.read === read) resource.read = original
            observed.delete(resource)
        }
    } catch {
        // Telemetry is optional, including on older or partial dispatchers.
    }
}
