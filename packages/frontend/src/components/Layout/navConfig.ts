import {
    CalendarDays,
    GitBranch,
    Heart,
    History,
    Image as ImageIcon,
    LayoutDashboard,
    Layers,
    Link2,
    MessageSquare,
    MicVocal,
    ScrollText,
    Settings,
    Shield,
    ShieldAlert,
    ToggleLeft,
    Trophy,
    Users,
    Boxes,
    Cog,
    ListChecks,
    Radio,
} from 'lucide-react'
import { brandIconComponent } from '@/components/ui/BrandIcon'
import type { AccessMode, FeatureToggleName, ModuleKey } from '@/types'

export interface NavItem {
    path: string
    labelKey: string
    icon: React.ComponentType<{ className?: string }>
    module: ModuleKey
    requiredMode?: AccessMode
    badge?: number
    /** Shown only while this feature flag is on. */
    featureFlag?: FeatureToggleName
}

export interface NavSection {
    titleKey: string
    items: NavItem[]
    /** Collapsed by default; opens on its own when one of its pages is active. */
    collapsible?: boolean
}

export const ADMIN_PATHS = ['/admin', '/admin/support']

/** /admin and every page below it: the admin area with its own sidebar. */
export function isAdminPath(pathname: string): boolean {
    return pathname === '/admin' || pathname.startsWith('/admin/')
}

export const navSections: NavSection[] = [
    {
        titleKey: 'sidebar.sections.listen',
        items: [
            {
                path: '/music',
                labelKey: 'sidebar.nav.nowPlaying',
                icon: Radio,
                module: 'music',
            },
            {
                path: '/music/week',
                labelKey: 'sidebar.nav.thisWeek',
                icon: CalendarDays,
                module: 'music',
            },
            {
                path: '/music/history',
                labelKey: 'sidebar.nav.trackHistory',
                icon: History,
                module: 'music',
            },
            {
                path: '/lyrics',
                labelKey: 'sidebar.nav.lyrics',
                icon: MicVocal,
                module: 'music',
            },
            {
                path: '/music/artists',
                labelKey: 'sidebar.nav.musicalTaste',
                icon: Heart,
                module: 'music',
            },
            {
                path: '/music/portrait',
                labelKey: 'sidebar.nav.portrait',
                icon: ImageIcon,
                module: 'music',
            },
        ],
    },
    {
        titleKey: 'sidebar.sections.server',
        items: [
            {
                path: '/overview',
                labelKey: 'sidebar.nav.dashboard',
                icon: LayoutDashboard,
                module: 'overview',
            },
            {
                path: '/settings',
                labelKey: 'sidebar.nav.serverSettings',
                icon: Settings,
                module: 'settings',
            },
            {
                path: '/lastfm',
                labelKey: 'sidebar.nav.lastFm',
                icon: brandIconComponent('lastfm'),
                module: 'integrations',
            },
            {
                path: '/spotify',
                labelKey: 'sidebar.nav.spotify',
                icon: brandIconComponent('spotify'),
                module: 'integrations',
                featureFlag: 'SPOTIFY_INTEGRATION',
            },
        ],
    },
    {
        titleKey: 'sidebar.sections.moreTools',
        collapsible: true,
        items: [
            {
                path: '/config',
                labelKey: 'sidebar.nav.config',
                icon: Cog,
                module: 'settings',
            },
            {
                path: '/moderation',
                labelKey: 'sidebar.nav.modCases',
                icon: Shield,
                module: 'moderation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/automod',
                labelKey: 'sidebar.nav.autoModeration',
                icon: ShieldAlert,
                module: 'moderation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/logs',
                labelKey: 'sidebar.nav.serverLogs',
                icon: ScrollText,
                module: 'moderation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/batch-jobs',
                labelKey: 'sidebar.nav.batchJobs',
                icon: ListChecks,
                module: 'moderation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/automessages',
                labelKey: 'sidebar.nav.autoMessages',
                icon: MessageSquare,
                module: 'automation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/embed-builder',
                labelKey: 'sidebar.nav.embedBuilder',
                icon: Layers,
                module: 'automation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/reaction-roles',
                labelKey: 'sidebar.nav.reactionRoles',
                icon: Link2,
                module: 'automation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/role-groups',
                labelKey: 'sidebar.nav.roleGroups',
                icon: Boxes,
                module: 'automation',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/guild-automation',
                labelKey: 'sidebar.nav.guildAutomation',
                icon: GitBranch,
                module: 'settings',
                requiredMode: 'manage',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/roles',
                labelKey: 'sidebar.nav.roles',
                icon: Users,
                module: 'settings',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/levels',
                labelKey: 'sidebar.nav.levelSystem',
                icon: Trophy,
                module: 'settings',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/twitch',
                labelKey: 'sidebar.nav.twitch',
                icon: brandIconComponent('twitch'),
                module: 'integrations',
                featureFlag: 'MANAGEMENT_SUITE',
            },
            {
                path: '/features',
                labelKey: 'sidebar.nav.features',
                icon: ToggleLeft,
                module: 'automation',
            },
        ],
    },
]
