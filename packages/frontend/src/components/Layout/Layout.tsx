import {
    type MouseEvent,
    type ReactNode,
    useEffect,
    useLayoutEffect,
    useRef,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Sidebar from './Sidebar'
import { isAdminPath } from './navConfig'
import VoteBadge from './VoteBadge'
import HeaderSearch from './HeaderSearch'
import MiniPlayer from './MiniPlayer'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useGuildStore } from '@/stores/guildStore'
import { getUserAvatarUrl } from '@/lib/discord'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import LanguageSwitcher from '@/components/ui/LanguageSwitcher'
import { ChevronDown, LogOut } from 'lucide-react'

interface LayoutProps {
    children: ReactNode
}

interface RouteCopy {
    title: string
    /** Browser tab title for the route. */
    documentTitle: string
}

const ROUTE_KEYS: Record<string, string> = {
    '/': 'dashboard',
    '/overview': 'dashboard',
    '/servers': 'servers',
    '/settings': 'serverSettings',
    '/moderation': 'moderation',
    '/automod': 'autoMod',
    '/logs': 'serverLogs',
    '/automessages': 'autoMessages',
    '/embed-builder': 'embedBuilder',
    '/reaction-roles': 'reactionRoles',
    '/role-groups': 'roleGroups',
    '/guild-automation': 'guildAutomation',
    '/levels': 'levels',
    '/lyrics': 'lyrics',
    '/lastfm': 'lastFm',
    '/spotify': 'spotify',
    '/twitch': 'twitch',
    '/features': 'features',
}

function useRouteCopy(pathname: string): RouteCopy {
    const { t } = useTranslation()

    let key: string
    if (pathname.startsWith('/music/history')) {
        key = 'trackHistory'
    } else if (pathname.startsWith('/music/week')) {
        key = 'serverWeek'
    } else if (pathname.startsWith('/music/artists')) {
        key = 'preferredArtists'
    } else if (pathname.startsWith('/music/portrait')) {
        key = 'portrait'
    } else if (pathname.startsWith('/music')) {
        key = 'music'
    } else {
        key = ROUTE_KEYS[pathname] ?? 'fallback'
    }

    const title = t(`layout.routes.${key}.title`)
    return {
        title,
        documentTitle: key === 'fallback' ? 'Lucky' : `${title} - Lucky`,
    }
}

function GuildChip() {
    const { selectedGuild } = useGuildSelection()
    const navigate = useNavigate()
    const { t } = useTranslation()

    if (!selectedGuild) {
        return (
            <button
                type='button'
                onClick={() => navigate('/servers')}
                className='lucky-focus-visible flex items-center gap-2 rounded-full bg-lucky-bg-active px-3 py-1.5 text-lucky-text-secondary transition-colors hover:bg-lucky-surface-highlight hover:text-lucky-text-primary'
                aria-label={t('common.selectServer')}
            >
                <span className='type-body-sm'>{t('common.selectServer')}</span>
                <ChevronDown className='h-3.5 w-3.5 shrink-0 text-lucky-text-subtle' />
            </button>
        )
    }

    return (
        <button
            type='button'
            onClick={() => navigate('/servers')}
            className='lucky-focus-visible flex min-w-0 items-center gap-2 rounded-full bg-lucky-bg-active px-2.5 py-1.5 text-left sm:px-3 transition-colors hover:bg-lucky-surface-highlight'
            title={t('sidebar.switchServer')}
        >
            <span className='sr-only'>
                {t('common.activeServerAriaLabel', {
                    name: selectedGuild.name,
                })}
            </span>
            <Avatar className='h-5 w-5 shrink-0' aria-hidden='true'>
                <AvatarImage
                    src={
                        selectedGuild.icon
                            ? `https://cdn.discordapp.com/icons/${selectedGuild.id}/${selectedGuild.icon}.png?size=64`
                            : undefined
                    }
                    alt={selectedGuild.name}
                />
                <AvatarFallback className='bg-lucky-bg-active text-[9px] font-semibold text-lucky-text-primary'>
                    {selectedGuild.name.substring(0, 2).toUpperCase()}
                </AvatarFallback>
            </Avatar>
            <p
                className='type-body-sm truncate max-w-[72px] text-lucky-text-primary sm:max-w-[140px]'
                aria-hidden='true'
            >
                {selectedGuild.name}
            </p>
            <ChevronDown className='h-3.5 w-3.5 shrink-0 text-lucky-text-subtle' />
        </button>
    )
}

function UserMenu() {
    const { user, logout } = useAuthStore()
    const { memberContext } = useGuildStore()
    const { t } = useTranslation()
    const profileName =
        memberContext?.nickname || user?.globalName || user?.username || 'User'
    const avatarSrc =
        user?.avatar && user?.id
            ? getUserAvatarUrl(user.id, user.avatar)
            : undefined

    return (
        <div className='flex items-center gap-2 rounded-full bg-lucky-bg-active px-2 py-1'>
            <Avatar className='h-6 w-6 shrink-0'>
                <AvatarImage src={avatarSrc} alt={profileName} />
                <AvatarFallback className='bg-lucky-bg-active text-[10px] font-semibold text-lucky-text-primary'>
                    {(user?.username || 'U').substring(0, 2).toUpperCase()}
                </AvatarFallback>
            </Avatar>
            <span className='type-body-sm hidden max-w-[120px] truncate text-lucky-text-primary sm:block'>
                {profileName}
            </span>
            <button
                type='button'
                onClick={logout}
                className='lucky-focus-visible flex min-h-[28px] min-w-[28px] items-center justify-center rounded-full text-lucky-text-subtle transition-colors hover:bg-lucky-error/10 hover:text-lucky-error-text'
                aria-label={t('common.logout')}
                title={t('common.logout')}
            >
                <LogOut className='h-3.5 w-3.5' aria-hidden='true' />
            </button>
        </div>
    )
}

function Layout({ children }: LayoutProps) {
    const { t } = useTranslation()
    const location = useLocation()
    const routeCopy = useRouteCopy(location.pathname)
    const mainRef = useRef<HTMLElement>(null)
    // The admin area uses the full width, and from lg up <main> is the one
    // that scrolls, so the admin toolbar can stick to its top.
    const adminArea = isAdminPath(location.pathname)

    // The tab follows the current route. A layout effect runs before the
    // pages' own effects, so a page that sets a more specific title
    // (usePageMetadata) still wins, and leaving it never keeps its title.
    useLayoutEffect(() => {
        document.title = routeCopy.documentTitle
    }, [routeCopy.documentTitle])

    // A new page opens at its top. The shell scrolls in <main> on desktop and
    // the window on small screens, so both are reset on every route change.
    useEffect(() => {
        mainRef.current?.scrollTo?.({ top: 0 })
        window.scrollTo?.({ top: 0 })
    }, [location.pathname])

    const handleSkipLinkClick = (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault()
        mainRef.current?.focus({ preventScroll: true })
    }

    return (
        <div className='lucky-shell lucky-shell-authenticated flex min-h-screen flex-col lg:h-screen lg:gap-2 lg:p-2'>
            <a
                className='lucky-skip-link'
                href='#lucky-main-content'
                onClick={handleSkipLinkClick}
            >
                {t('ui.nav.skipToContent')}
            </a>
            <div className='flex min-h-0 flex-1 lg:gap-2'>
                <Sidebar />
                <div className='flex min-w-0 flex-1 flex-col bg-lucky-bg-secondary lg:overflow-hidden lg:rounded-xl'>
                    <header className='lucky-shell-header sticky top-0 z-30 relative'>
                        {/* Compact context bar, not a page heading: it is a <p>,
                            and every routed page owns its own single H1. From
                            lg up the sidebar marks the page and the H1 sits
                            right below, so the bar does not restate it. */}
                        {/* pl-16 (64px) clears the fixed mobile menu button in
                            Sidebar.tsx (left-3 + 44px = 56px right edge) below lg. */}
                        <div
                            className={cn(
                                'mx-auto flex w-full items-center justify-between gap-2 pl-16 sm:gap-4 pr-4 md:pr-6 lg:pl-6',
                                adminArea
                                    ? 'py-2.5 md:py-3'
                                    : 'max-w-[1400px] py-3 md:py-3.5',
                            )}
                        >
                            <div className='min-w-0 md:w-56 md:shrink-0 lg:hidden'>
                                <p className='type-body font-bold text-lucky-text-primary leading-tight truncate'>
                                    {routeCopy.title}
                                </p>
                            </div>
                            <HeaderSearch />
                            <div className='flex min-w-0 items-center gap-2'>
                                <VoteBadge />
                                <LanguageSwitcher />
                                <GuildChip />
                                <UserMenu />
                            </div>
                        </div>
                    </header>

                    <main
                        ref={mainRef}
                        id='lucky-main-content'
                        className='scrollbar-thin flex-1 min-w-0 overflow-y-auto lg:min-h-0'
                        tabIndex={-1}
                    >
                        <div
                            className={cn(
                                'mx-auto w-full',
                                adminArea
                                    ? 'px-4 pb-6 pt-4 md:px-6'
                                    : 'max-w-[1400px] px-4 py-6 md:px-6 lg:px-8 lg:py-7',
                            )}
                        >
                            {children}
                        </div>
                    </main>
                </div>
            </div>
            {location.pathname !== '/music' && <MiniPlayer />}
        </div>
    )
}

export default Layout
