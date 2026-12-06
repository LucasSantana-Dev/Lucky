import { describe, expect, test } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { type ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import {
    parsePeriod,
    parseScope,
    useAdminFilters,
    withAdminFilters,
} from './useAdminFilters'

function setup(initial = '/admin/overview') {
    const wrapper = ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[initial]}>{children}</MemoryRouter>
    )
    return renderHook(
        () => ({ filters: useAdminFilters(), location: useLocation() }),
        { wrapper },
    )
}

describe('useAdminFilters', () => {
    test('defaults to 7 days and external servers', () => {
        const { result } = setup()
        expect(result.current.filters.period).toBe('7d')
        expect(result.current.filters.scope).toBe('external')
    })

    test('reads period and scope from the URL', () => {
        const { result } = setup('/admin/servers?period=30d&scope=all')
        expect(result.current.filters.period).toBe('30d')
        expect(result.current.filters.scope).toBe('all')
    })

    test('invalid values fall back to the defaults', () => {
        const { result } = setup('/admin/servers?period=1y&scope=mine')
        expect(result.current.filters.period).toBe('7d')
        expect(result.current.filters.scope).toBe('external')
        expect(parsePeriod(null)).toBe('7d')
        expect(parseScope('all')).toBe('all')
    })

    test('writes changes to the URL and drops defaults', () => {
        const { result } = setup('/admin/servers?health=active')
        act(() => result.current.filters.setPeriod('24h'))
        expect(result.current.location.search).toBe('?health=active&period=24h')
        act(() => result.current.filters.setScope('all'))
        expect(result.current.location.search).toContain('scope=all')
        act(() => result.current.filters.setPeriod('7d'))
        expect(result.current.location.search).not.toContain('period')
        act(() => result.current.filters.update({ health: null }))
        expect(result.current.location.search).toBe('?scope=all')
    })

    test('link keeps only period and scope, plus extras', () => {
        const { result } = setup('/admin/servers?period=14d&health=left&q=x')
        expect(result.current.filters.link('/admin/commands')).toBe(
            '/admin/commands?period=14d',
        )
        expect(
            result.current.filters.link('/admin/servers', { health: 'new' }),
        ).toBe('/admin/servers?period=14d&health=new')
        expect(withAdminFilters('/admin', new URLSearchParams())).toBe('/admin')
    })

    test('link drops invalid and default values instead of carrying them', () => {
        expect(
            withAdminFilters(
                '/admin/live',
                new URLSearchParams('period=1y&scope=everything'),
            ),
        ).toBe('/admin/live')
        expect(
            withAdminFilters(
                '/admin/live',
                new URLSearchParams('period=7d&scope=all'),
            ),
        ).toBe('/admin/live?scope=all')
    })
})
