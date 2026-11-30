import { useCallback } from 'react'
import { api } from '@/services/api'
import type { QueueState } from '@/types'

/** Keys passed through sendCommand for per-control busy state. */
export type MusicActionKey =
    | 'play'
    | 'pause'
    | 'resume'
    | 'skip'
    | 'previous'
    | 'stop'
    | 'volume'
    | 'shuffle'
    | 'repeat'
    | 'seek'
    | 'remove'
    | 'move'
    | 'clear'
    | 'import'

type SendCommand = (
    action: () => Promise<unknown>,
    optimistic?: Partial<QueueState>,
    actionKey?: MusicActionKey,
) => Promise<boolean | undefined> | undefined

export function useMusicCommands(
    guildId: string | undefined,
    sendCommand: SendCommand,
    tracks: QueueState['tracks'],
) {
    const play = useCallback(
        (query: string, voiceChannelId?: string, now = false) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.play(guildId, query, voiceChannelId, now),
                undefined,
                'play',
            )
        },
        [guildId, sendCommand],
    )

    const pause = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.pause(guildId),
            {
                isPlaying: false,
                isPaused: true,
            },
            'pause',
        )
    }, [guildId, sendCommand])

    const resume = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.resume(guildId),
            {
                isPlaying: true,
                isPaused: false,
            },
            'resume',
        )
    }, [guildId, sendCommand])

    const skip = useCallback(() => {
        if (!guildId) return
        return sendCommand(() => api.music.skip(guildId), undefined, 'skip')
    }, [guildId, sendCommand])

    const previous = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.previous(guildId),
            undefined,
            'previous',
        )
    }, [guildId, sendCommand])

    const stop = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.stop(guildId),
            {
                isPlaying: false,
                isPaused: false,
                currentTrack: null,
                tracks: [],
            },
            'stop',
        )
    }, [guildId, sendCommand])

    const setVolume = useCallback(
        (volume: number) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.volume(guildId, volume),
                {
                    volume,
                },
                'volume',
            )
        },
        [guildId, sendCommand],
    )

    const shuffle = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.shuffle(guildId),
            undefined,
            'shuffle',
        )
    }, [guildId, sendCommand])

    const setRepeatMode = useCallback(
        (mode: 'off' | 'track' | 'queue' | 'autoplay') => {
            if (!guildId) return
            return sendCommand(
                () => api.music.repeat(guildId, mode),
                {
                    repeatMode: mode,
                },
                'repeat',
            )
        },
        [guildId, sendCommand],
    )

    const seek = useCallback(
        (position: number) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.seek(guildId, position),
                {
                    position,
                },
                'seek',
            )
        },
        [guildId, sendCommand],
    )

    const removeTrack = useCallback(
        (index: number) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.removeTrack(guildId, index),
                {
                    tracks: tracks.filter((_, i) => i !== index),
                },
                'remove',
            )
        },
        [guildId, sendCommand, tracks],
    )

    const moveTrack = useCallback(
        (from: number, to: number) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.moveTrack(guildId, from, to),
                undefined,
                'move',
            )
        },
        [guildId, sendCommand],
    )

    const clearQueue = useCallback(() => {
        if (!guildId) return
        return sendCommand(
            () => api.music.clearQueue(guildId),
            { tracks: [] },
            'clear',
        )
    }, [guildId, sendCommand])

    const importPlaylist = useCallback(
        (url: string, voiceChannelId?: string) => {
            if (!guildId) return
            return sendCommand(
                () => api.music.importPlaylist(guildId, url, voiceChannelId),
                undefined,
                'import',
            )
        },
        [guildId, sendCommand],
    )

    return {
        play,
        pause,
        resume,
        skip,
        previous,
        stop,
        setVolume,
        shuffle,
        setRepeatMode,
        seek,
        removeTrack,
        moveTrack,
        clearQueue,
        importPlaylist,
    }
}
