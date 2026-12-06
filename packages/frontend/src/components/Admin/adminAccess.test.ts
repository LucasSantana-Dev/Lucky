import { describe, expect, test } from 'vitest'
import {
    adminNavFor,
    canViewAdmin,
    canViewAdminPage,
    canWriteAdmin,
} from './adminAccess'

const ids = (role: Parameters<typeof adminNavFor>[0]) =>
    adminNavFor(role).flatMap((g) => g.items.map((i) => i.id))

describe('admin access matrix', () => {
    test('developer sees every page and can write', () => {
        expect(ids('developer')).toEqual([
            'overview',
            'live',
            'servers',
            'commands',
            'acquisition',
            'support',
            'flags',
            'system',
        ])
        expect(canWriteAdmin('developer')).toBe(true)
    })

    test('maintainer sees every page, read only', () => {
        expect(ids('maintainer')).toEqual(ids('developer'))
        expect(canWriteAdmin('maintainer')).toBe(false)
    })

    test('support sees overview, live, servers and support only', () => {
        expect(ids('support')).toEqual([
            'overview',
            'live',
            'servers',
            'support',
        ])
        for (const page of [
            'commands',
            'acquisition',
            'flags',
            'system',
        ] as const)
            expect(canViewAdminPage('support', page)).toBe(false)
        expect(canWriteAdmin('support')).toBe(false)
        expect(adminNavFor('support').map((g) => g.id)).toEqual([
            'monitor',
            'analyze',
            'manage',
        ])
    })

    test('no role sees nothing', () => {
        expect(canViewAdmin(null)).toBe(false)
        expect(ids(null)).toEqual([])
        expect(canViewAdminPage(null, 'overview')).toBe(false)
    })
})
