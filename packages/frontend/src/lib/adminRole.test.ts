import { describe, expect, test } from 'vitest'
import { readAdminRole, selectAdminRole } from './adminRole'

describe('readAdminRole', () => {
    test('keeps a known role', () => {
        expect(readAdminRole('maintainer', false)).toBe('maintainer')
        expect(readAdminRole('support', false)).toBe('support')
        expect(readAdminRole('developer', false)).toBe('developer')
    })

    test('falls back to isDeveloper on an older backend', () => {
        expect(readAdminRole(undefined, true)).toBe('developer')
        expect(readAdminRole(undefined, false)).toBeNull()
        expect(readAdminRole('owner', false)).toBeNull()
    })

    test('selectAdminRole reads persisted state without adminRole', () => {
        expect(selectAdminRole({ isDeveloper: true })).toBe('developer')
        expect(selectAdminRole({ adminRole: null, isDeveloper: false })).toBe(
            null,
        )
    })
})
