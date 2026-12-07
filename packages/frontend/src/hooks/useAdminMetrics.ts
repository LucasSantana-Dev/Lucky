import { useQuery } from '@tanstack/react-query'
import { api } from '@/services/api'
import { useAdminFilters } from './useAdminFilters'

/** The backend aggregates once per request; a minute is fresh enough. */
const STALE_MS = 60_000
/** The bot writes its live reading every minute. */
const POLL_MS = 60_000

export function useAdminOverview() {
    const { period, scope } = useAdminFilters()
    return useQuery({
        queryKey: ['admin', 'overview', period, scope],
        queryFn: async () =>
            (await api.admin.getOverview({ period, scope })).data,
        staleTime: STALE_MS,
    })
}

export function useAdminServers() {
    const { period, scope } = useAdminFilters()
    return useQuery({
        queryKey: ['admin', 'servers', period, scope],
        queryFn: async () =>
            (await api.admin.getServers({ period, scope })).data,
        staleTime: STALE_MS,
    })
}

export function useAdminServerDetail(guildId: string | undefined) {
    const { period, scope } = useAdminFilters()
    return useQuery({
        queryKey: ['admin', 'server', guildId, period, scope],
        queryFn: async () =>
            (await api.admin.getServer(guildId as string, { period, scope }))
                .data,
        enabled: Boolean(guildId),
        staleTime: STALE_MS,
    })
}

export function useAdminCommands() {
    const { period, scope } = useAdminFilters()
    return useQuery({
        queryKey: ['admin', 'commands', period, scope],
        queryFn: async () =>
            (await api.admin.getCommands({ period, scope })).data,
        staleTime: STALE_MS,
    })
}

export function useAdminAcquisition() {
    const { period, scope } = useAdminFilters()
    return useQuery({
        queryKey: ['admin', 'acquisition', period, scope],
        queryFn: async () =>
            (await api.admin.getAcquisition({ period, scope })).data,
        staleTime: STALE_MS,
    })
}

export function useAdminSystem() {
    return useQuery({
        queryKey: ['admin', 'system'],
        queryFn: async () => (await api.admin.getSystem()).data,
        staleTime: STALE_MS,
        refetchInterval: POLL_MS,
    })
}

/** Live sessions and errors (the operations reading), polled every minute. */
export function useAdminOperations() {
    return useQuery({
        queryKey: ['admin', 'operations'],
        queryFn: async () => (await api.admin.getOperations()).data,
        staleTime: STALE_MS,
        refetchInterval: POLL_MS,
    })
}
