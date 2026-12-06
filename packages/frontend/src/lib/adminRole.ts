import type { AdminRole } from '@/types'

/**
 * The admin role from the auth status. A backend that predates adminRole
 * sends only isDeveloper, which maps to the developer role.
 */
export function readAdminRole(
    role: unknown,
    isDeveloper: boolean,
): AdminRole | null {
    if (role === 'developer' || role === 'maintainer' || role === 'support')
        return role
    return isDeveloper ? 'developer' : null
}

/** Selector: the admin role, falling back to isDeveloper for old state. */
export function selectAdminRole(state: {
    adminRole?: AdminRole | null
    isDeveloper?: boolean
}): AdminRole | null {
    return readAdminRole(state.adminRole, Boolean(state.isDeveloper))
}
