import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api'

/**
 * What is playing in the server, read once over REST and refreshed on a
 * timer. The layout's mini player already holds the live SSE connection, so
 * the overview does not open a second one.
 */
export function useNowPlaying(guildId: string | undefined, enabled = true) {
    return useQuery({
        queryKey: ['music', 'nowPlaying', guildId],
        queryFn: async () => {
            if (!guildId) throw new Error('Guild ID is required')
            const response = await api.music.getState(guildId)
            return response.data
        },
        enabled: !!guildId && enabled,
        refetchInterval: 15_000,
        retry: false,
    })
}

/** The week in music (GET /guilds/:id/music/recap), same data as /music/week. */
export function useGuildRecap(guildId: string | undefined, enabled = true) {
    return useQuery({
        queryKey: ['music', 'recap', guildId],
        queryFn: async () => {
            if (!guildId) throw new Error('Guild ID is required')
            const response = await api.recap.get(guildId)
            return response.data
        },
        enabled: !!guildId && enabled,
        retry: false,
    })
}
