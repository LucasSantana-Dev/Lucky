import type { AdminServerHealth, AdminServerRow } from '@lucky/shared/constants'
import { ADMIN_HEALTH_STATES } from './adminGlossary'

export type ServerFilters = {
    health: AdminServerHealth[]
    presence: 'all' | 'in' | 'left'
    source: string
    played: 'all' | 'yes' | 'no'
}

/** Reads the servers filters from the URL; unknown values are ignored. */
export function parseServerFilters(params: URLSearchParams): ServerFilters {
    const health = (params.get('health') ?? '')
        .split(',')
        .filter((h): h is AdminServerHealth =>
            (ADMIN_HEALTH_STATES as string[]).includes(h),
        )
    const presence = params.get('presence')
    const played = params.get('played')
    return {
        health,
        presence: presence === 'in' || presence === 'left' ? presence : 'all',
        source: params.get('source') ?? '',
        played: played === 'yes' || played === 'no' ? played : 'all',
    }
}

/** Key used for servers with no recorded join source. */
export const UNKNOWN_SOURCE = '_none'

export function applyServerFilters(
    rows: AdminServerRow[],
    f: ServerFilters,
): AdminServerRow[] {
    return rows.filter((r) => {
        if (f.health.length > 0 && !f.health.includes(r.health)) return false
        if (f.presence === 'in' && !r.inGuild) return false
        if (f.presence === 'left' && r.inGuild) return false
        if (f.source) {
            const src = r.joinSource ?? UNKNOWN_SOURCE
            if (src !== f.source) return false
        }
        if (f.played === 'yes' && r.plays === 0 && !r.lastPlayAt) return false
        if (f.played === 'no' && (r.plays > 0 || r.lastPlayAt)) return false
        return true
    })
}
