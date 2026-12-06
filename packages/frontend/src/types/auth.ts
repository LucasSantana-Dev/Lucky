export interface User {
    id: string
    username: string
    discriminator?: string
    globalName?: string | null
    avatar: string | null
    email?: string
    isDeveloper?: boolean
    /** Admin panel access. Older backends send only isDeveloper. */
    adminRole?: AdminRole | null
}

/**
 * developer: the whole admin panel, can change things. maintainer: every
 * admin page, read only. support: overview, live, servers and support, read
 * only. See components/Admin/adminAccess.ts.
 */
export type AdminRole = 'developer' | 'maintainer' | 'support'

export interface AuthStatus {
    authenticated: boolean
    user?: User
    adminRole?: AdminRole | null
}
