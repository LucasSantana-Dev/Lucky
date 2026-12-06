import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
    ADMIN_PERIODS,
    ADMIN_SCOPES,
    type AdminPeriod,
    type AdminScope,
} from '@lucky/shared/constants'

export const DEFAULT_PERIOD: AdminPeriod = '7d'
export const DEFAULT_SCOPE: AdminScope = 'external'

/** Search params that travel with every admin link. */
const SHARED_KEYS = ['period', 'scope'] as const

export function parsePeriod(value: string | null): AdminPeriod {
    return (ADMIN_PERIODS as readonly string[]).includes(value ?? '')
        ? (value as AdminPeriod)
        : DEFAULT_PERIOD
}

export function parseScope(value: string | null): AdminScope {
    return (ADMIN_SCOPES as readonly string[]).includes(value ?? '')
        ? (value as AdminScope)
        : DEFAULT_SCOPE
}

/**
 * Builds `path` plus the shared period/scope params found in `search`, so a
 * link keeps the window the reader picked. `extra` adds or overrides params.
 */
export function withAdminFilters(
    path: string,
    search: URLSearchParams,
    extra: Record<string, string> = {},
): string {
    const next = new URLSearchParams()
    for (const key of SHARED_KEYS) {
        const value = search.get(key)
        if (value) next.set(key, value)
    }
    for (const [key, value] of Object.entries(extra)) next.set(key, value)
    const query = next.toString()
    return query ? `${path}?${query}` : path
}

/**
 * Period and scope of the admin analytics pages, kept in the URL so a link
 * is shareable and the choice survives moving between admin pages. Values
 * that are missing or invalid fall back to 7d and external. A default is
 * left out of the URL to keep links short.
 */
export function useAdminFilters() {
    const [params, setParams] = useSearchParams()
    const period = parsePeriod(params.get('period'))
    const scope = parseScope(params.get('scope'))

    const update = useCallback(
        (patch: Record<string, string | null>) => {
            setParams(
                (prev) => {
                    const next = new URLSearchParams(prev)
                    for (const [key, value] of Object.entries(patch)) {
                        if (value === null || value === '') next.delete(key)
                        else next.set(key, value)
                    }
                    return next
                },
                { replace: true },
            )
        },
        [setParams],
    )

    const setPeriod = useCallback(
        (value: AdminPeriod) =>
            update({ period: value === DEFAULT_PERIOD ? null : value }),
        [update],
    )
    const setScope = useCallback(
        (value: AdminScope) =>
            update({ scope: value === DEFAULT_SCOPE ? null : value }),
        [update],
    )
    const link = useCallback(
        (path: string, extra?: Record<string, string>) =>
            withAdminFilters(path, params, extra),
        [params],
    )

    return useMemo(
        () => ({
            period,
            scope,
            params,
            setPeriod,
            setScope,
            /** Sets or clears (null or '') any search params at once. */
            update,
            /** A link to another admin page that keeps period and scope. */
            link,
        }),
        [period, scope, params, setPeriod, setScope, update, link],
    )
}
