import {
    Activity,
    Cpu,
    LayoutDashboard,
    LifeBuoy,
    Server,
    Terminal,
    ToggleLeft,
    TrendingUp,
    type LucideIcon,
} from 'lucide-react'
import type { AdminRole } from '@/types'

/**
 * Who sees what in the admin panel. One place for the matrix: the nav, the
 * route guards and the write controls all read it.
 *
 * - developer: every page, can change things (flags).
 * - maintainer: every page, read only.
 * - support: overview, live, servers and support, read only.
 */
export type AdminPageId =
    | 'overview'
    | 'live'
    | 'servers'
    | 'commands'
    | 'acquisition'
    | 'support'
    | 'flags'
    | 'system'

export type AdminNavItem = {
    id: AdminPageId
    path: string
    labelKey: string
    icon: LucideIcon
}

export type AdminNavGroup = {
    id: 'monitor' | 'analyze' | 'manage'
    labelKey: string
    items: AdminNavItem[]
}

export const ADMIN_NAV: AdminNavGroup[] = [
    {
        id: 'monitor',
        labelKey: 'admin.nav.groups.monitor',
        items: [
            {
                id: 'overview',
                path: '/admin/overview',
                labelKey: 'admin.nav.overview',
                icon: LayoutDashboard,
            },
            {
                id: 'live',
                path: '/admin/live',
                labelKey: 'admin.nav.live',
                icon: Activity,
            },
        ],
    },
    {
        id: 'analyze',
        labelKey: 'admin.nav.groups.analyze',
        items: [
            {
                id: 'servers',
                path: '/admin/servers',
                labelKey: 'admin.nav.servers',
                icon: Server,
            },
            {
                id: 'commands',
                path: '/admin/commands',
                labelKey: 'admin.nav.commands',
                icon: Terminal,
            },
            {
                id: 'acquisition',
                path: '/admin/acquisition',
                labelKey: 'admin.nav.acquisition',
                icon: TrendingUp,
            },
        ],
    },
    {
        id: 'manage',
        labelKey: 'admin.nav.groups.manage',
        items: [
            {
                id: 'support',
                path: '/admin/support',
                labelKey: 'admin.nav.support',
                icon: LifeBuoy,
            },
            {
                id: 'flags',
                path: '/admin/flags',
                labelKey: 'admin.nav.flags',
                icon: ToggleLeft,
            },
            {
                id: 'system',
                path: '/admin/system',
                labelKey: 'admin.nav.system',
                icon: Cpu,
            },
        ],
    },
]

const ALL_PAGES: AdminPageId[] = ADMIN_NAV.flatMap((g) =>
    g.items.map((i) => i.id),
)

const PAGES_BY_ROLE: Record<AdminRole, readonly AdminPageId[]> = {
    developer: ALL_PAGES,
    maintainer: ALL_PAGES,
    support: ['overview', 'live', 'servers', 'support'],
}

export function canViewAdmin(role: AdminRole | null): role is AdminRole {
    return role !== null
}

export function canViewAdminPage(
    role: AdminRole | null,
    page: AdminPageId,
): boolean {
    return role !== null && PAGES_BY_ROLE[role].includes(page)
}

/** Only the developer changes anything (flags today). */
export function canWriteAdmin(role: AdminRole | null): boolean {
    return role === 'developer'
}

/** The nav groups and items a role sees; empty groups are dropped. */
export function adminNavFor(role: AdminRole | null): AdminNavGroup[] {
    return ADMIN_NAV.map((group) => ({
        ...group,
        items: group.items.filter((item) => canViewAdminPage(role, item.id)),
    })).filter((group) => group.items.length > 0)
}
