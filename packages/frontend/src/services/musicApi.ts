import type { AxiosInstance } from 'axios'
import type { QueueState, MusicCommandResult, TrackSuggestion } from '@/types'

export function createMusicApi(apiClient: AxiosInstance) {
    return {
        /** Songs matching what was typed, for the list under the search box. */
        searchTracks: (q: string, signal?: AbortSignal) =>
            apiClient.get<{ tracks: TrackSuggestion[] }>('/music/search', {
                params: { q },
                signal,
            }),
        /** The viewer's 👍/👎 on a track the player shows. */
        getTrackVote: (guildId: string, trackId: string) =>
            apiClient.get<MusicCommandResult>(
                `/guilds/${guildId}/music/tracks/${encodeURIComponent(trackId)}/vote`,
            ),
        /** Saves it (null takes it back); `artist` also votes on the artist. */
        setTrackVote: (
            guildId: string,
            trackId: string,
            vote: 'like' | 'dislike' | null,
            artist = false,
        ) =>
            apiClient.put<MusicCommandResult>(
                `/guilds/${guildId}/music/tracks/${encodeURIComponent(trackId)}/vote`,
                artist ? { vote, artist: true } : { vote },
            ),
        getState: (guildId: string) =>
            apiClient.get<QueueState>(`/guilds/${guildId}/music/state`),
        play: (
            guildId: string,
            query: string,
            voiceChannelId?: string,
            now = false,
        ) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/play`,
                now
                    ? { query, voiceChannelId, now: true }
                    : { query, voiceChannelId },
            ),
        pause: (guildId: string) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/pause`,
            ),
        resume: (guildId: string) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/resume`,
            ),
        skip: (guildId: string) =>
            apiClient.post<MusicCommandResult>(`/guilds/${guildId}/music/skip`),
        previous: (guildId: string) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/previous`,
            ),
        stop: (guildId: string) =>
            apiClient.post<MusicCommandResult>(`/guilds/${guildId}/music/stop`),
        volume: (guildId: string, volume: number) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/volume`,
                { volume },
            ),
        shuffle: (guildId: string) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/shuffle`,
            ),
        repeat: (
            guildId: string,
            mode: 'off' | 'track' | 'queue' | 'autoplay',
        ) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/repeat`,
                { mode },
            ),
        seek: (guildId: string, position: number) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/seek`,
                { position },
            ),
        getQueue: (guildId: string) =>
            apiClient.get<{
                currentTrack: QueueState['currentTrack']
                tracks: QueueState['tracks']
                total: number
            }>(`/guilds/${guildId}/music/queue`),
        moveTrack: (guildId: string, from: number, to: number) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/queue/move`,
                { from, to },
            ),
        removeTrack: (guildId: string, index: number) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/queue/remove`,
                { index },
            ),
        clearQueue: (guildId: string) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/queue/clear`,
            ),
        importPlaylist: (
            guildId: string,
            url: string,
            voiceChannelId?: string,
        ) =>
            apiClient.post<MusicCommandResult>(
                `/guilds/${guildId}/music/import`,
                { url, voiceChannelId },
            ),
        createSSEConnection: (guildId: string): EventSource => {
            return new EventSource(`/api/guilds/${guildId}/music/stream`, {
                withCredentials: true,
            })
        },
    }
}
