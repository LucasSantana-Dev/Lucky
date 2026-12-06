export interface User {
    id: string
    username: string
    discriminator?: string
    globalName?: string | null
    avatar: string | null
    email?: string
    isDeveloper?: boolean
    adminRole?: 'developer' | 'maintainer' | 'support' | null
}

export interface AuthStatus {
    authenticated: boolean
    user?: User
}
