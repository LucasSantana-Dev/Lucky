import type { GuildQueueEvents } from 'discord-player'

// discord-player 7.2 only forwards each disable flag when its settings exist.
// A new queue has no cached settings, so FiltersChain otherwise creates both
// effects and runs them on every PCM sample. Supply the library defaults only
// for disabled effects. The dispatcher then skips allocating their transforms.
export const respectDisabledEffects: GuildQueueEvents['willPlayTrack'] = (
    _queue,
    _track,
    { dispatcherConfig },
    done,
) => {
    try {
        if (dispatcherConfig.disableCompressor) {
            dispatcherConfig.compressor ??= {
                threshold: -20,
                ratio: 4,
                attack: 20,
                release: 100,
                makeupGain: 0,
                kneeWidth: 6,
            }
        }
        if (dispatcherConfig.disableReverb) {
            dispatcherConfig.reverb ??= {
                roomSize: 0.5,
                damping: 0.5,
                wetLevel: 0.3,
                dryLevel: 0.7,
            }
        }
    } finally {
        // The player waits for this callback before starting the track.
        done()
    }
}
