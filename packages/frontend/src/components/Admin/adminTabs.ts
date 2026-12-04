import { Activity, LifeBuoy, Server, ToggleLeft } from 'lucide-react'

/**
 * The admin area: one page per concern (operations, servers, flags,
 * support) under /admin/*, so a new tool gets its own tab instead of
 * growing a single page. pages/Admin.tsx gates access and draws the tabs.
 */
export const ADMIN_TABS = [
    {
        path: '/admin/operations',
        labelKey: 'admin.tabs.operations',
        icon: Activity,
    },
    { path: '/admin/servers', labelKey: 'admin.tabs.servers', icon: Server },
    { path: '/admin/flags', labelKey: 'admin.tabs.flags', icon: ToggleLeft },
    { path: '/admin/support', labelKey: 'admin.tabs.support', icon: LifeBuoy },
]
