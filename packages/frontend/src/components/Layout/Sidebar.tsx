import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import {
    ChevronDown,
    LifeBuoy,
    Megaphone,
    Menu,
    ShieldCheck,
} from 'lucide-react'
import { UPDATES_FOLLOW_URL } from '@lucky/shared/constants'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useAuthStore } from '@/stores/authStore'
import { selectAdminRole } from '@/lib/adminRole'
import { cn } from '@/lib/utils'
import type { AccessMode, ModuleKey } from '@/types'
import {
    ADMIN_PATHS,
    isAdminPath,
    navSections,
    type NavSection,
} from './navConfig'
import { useFeatureFlags } from '@/hooks/useFeatureFlag'
import { useNavigation } from './useNavigation'

// Only admins under /admin/* need it, so it is not in the main bundle.
const AdminSidebar = lazy(() => import('@/components/Admin/AdminSidebar'))

interface NavSectionsProps {
    isActive: (path: string) => boolean
    canViewModule: (module: ModuleKey, requiredMode?: AccessMode) => boolean
    hasAdminAccess: boolean
}

interface NavLinkItemProps {
    to: string
    label: string
    icon: React.ComponentType<{ className?: string }>
    active: boolean
    badge?: number
}

function NavLinkItem({
    to,
    label,
    icon: Icon,
    active,
    badge,
}: NavLinkItemProps) {
    return (
        <li>
            <Link
                to={to}
                data-active={active ? 'true' : 'false'}
                aria-current={active ? 'page' : undefined}
                className={cn(
                    'lucky-focus-visible group relative flex min-h-[38px] items-center gap-2.5 rounded-md px-2.5 py-2 transition-colors duration-120',
                    active
                        ? 'bg-lucky-bg-active text-lucky-text-primary'
                        : 'text-lucky-text-tertiary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary',
                )}
            >
                <span
                    className={cn(
                        'absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r transition-colors duration-120',
                        active ? 'bg-lucky-brand' : 'bg-transparent',
                    )}
                    aria-hidden='true'
                />
                <Icon
                    className={cn(
                        'h-4 w-4 shrink-0 transition-colors duration-120',
                        active
                            ? 'text-lucky-brand-text'
                            : 'text-lucky-text-subtle group-hover:text-lucky-text-tertiary',
                    )}
                    aria-hidden='true'
                />
                <span className='type-body-sm truncate font-medium'>
                    {label}
                </span>
                {badge !== undefined && badge > 0 && (
                    <span
                        className='ml-auto inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-lucky-brand-strong px-1 text-[11px] font-semibold text-white'
                        aria-label={`${badge} notifications`}
                    >
                        {badge > 99 ? '99+' : badge}
                    </span>
                )}
            </Link>
        </li>
    )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
    return (
        <p
            className='type-meta mb-2 px-2 text-lucky-text-subtle uppercase tracking-[0.22em] text-[10px] font-semibold'
            aria-hidden='true'
        >
            {children}
        </p>
    )
}

function NavSectionBlock({
    section,
    isActive,
    canViewModule,
    bordered,
}: {
    section: NavSection
    isActive: (path: string) => boolean
    canViewModule: (module: ModuleKey, requiredMode?: AccessMode) => boolean
    bordered: boolean
}) {
    const { t } = useTranslation()
    const { isOn } = useFeatureFlags()
    const items = section.items.filter(
        (item) =>
            canViewModule(item.module, item.requiredMode) &&
            (!item.featureFlag || isOn(item.featureFlag)),
    )
    const hasActive = items.some((item) => isActive(item.path))
    const [open, setOpen] = useState(!section.collapsible || hasActive)

    useEffect(() => {
        if (hasActive) setOpen(true)
    }, [hasActive])

    if (items.length === 0) return null
    const listId = `nav-section-${section.titleKey.replace(/\W+/g, '-')}`
    const title = t(section.titleKey)

    return (
        <div className={cn(bordered && 'border-t border-lucky-border/70 pt-4')}>
            {section.collapsible ? (
                <button
                    type='button'
                    onClick={() => setOpen((v) => !v)}
                    aria-expanded={open}
                    aria-controls={listId}
                    className='lucky-focus-visible mb-2 flex w-full items-center justify-between rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-lucky-text-subtle hover:text-lucky-text-tertiary'
                >
                    {title}
                    <ChevronDown
                        className={cn(
                            'h-3.5 w-3.5 transition-transform duration-120',
                            open && 'rotate-180',
                        )}
                        aria-hidden='true'
                    />
                </button>
            ) : (
                <SectionTitle>{title}</SectionTitle>
            )}
            {open && (
                <ul id={listId} className='space-y-0.5' role='list'>
                    {items.map((item) => (
                        <NavLinkItem
                            key={item.path}
                            to={item.path}
                            label={t(item.labelKey)}
                            icon={item.icon}
                            active={isActive(item.path)}
                            badge={item.badge}
                        />
                    ))}
                </ul>
            )}
        </div>
    )
}

function NavSections({
    isActive,
    canViewModule,
    hasAdminAccess,
}: NavSectionsProps) {
    const { t } = useTranslation()
    const adminLinks = [
        {
            to: ADMIN_PATHS[0],
            label: t('ui.nav.adminPanel'),
            icon: ShieldCheck,
        },
        {
            to: ADMIN_PATHS[1],
            label: t('sidebar.nav.supportReports'),
            icon: LifeBuoy,
        },
    ]
    return (
        <ScrollArea className='flex-1 py-3'>
            <nav aria-label={t('ui.nav.main')} className='space-y-4 px-2'>
                {navSections.map((section, index) => (
                    <NavSectionBlock
                        key={section.titleKey}
                        section={section}
                        isActive={isActive}
                        canViewModule={canViewModule}
                        bordered={index > 0}
                    />
                ))}
                {hasAdminAccess && (
                    <div className='border-t border-lucky-border/70 pt-4'>
                        <SectionTitle>{t('ui.nav.admin')}</SectionTitle>
                        <ul className='space-y-0.5' role='list'>
                            {adminLinks.map((link) => (
                                <NavLinkItem
                                    key={link.to}
                                    to={link.to}
                                    label={link.label}
                                    icon={link.icon}
                                    active={isActive(link.to)}
                                />
                            ))}
                        </ul>
                    </div>
                )}
            </nav>
        </ScrollArea>
    )
}

function SidebarBrand() {
    return (
        <Link
            to='/'
            className='lucky-focus-visible flex shrink-0 items-center gap-2.5 border-b border-lucky-border px-4 py-4 text-lucky-text-primary transition-colors hover:text-lucky-brand-text'
        >
            <img
                src='/lucky-logo-128.webp'
                alt='Lucky'
                width='26'
                height='26'
                className='h-[26px] w-[26px] shrink-0 rounded-full'
                loading='eager'
            />
            <span
                className='font-mono text-sm font-semibold tracking-tight'
                aria-hidden='true'
            >
                lucky<span className='text-lucky-brand-text'>.</span>
            </span>
        </Link>
    )
}

/** Opt-in product news: the support server's announcements channel, which
 * a server admin can Follow to get each update in their own channel. */
function SidebarUpdatesLink() {
    const { t } = useTranslation()
    return (
        <div className='shrink-0 border-t border-lucky-border px-2 py-3'>
            <a
                href={UPDATES_FOLLOW_URL}
                target='_blank'
                rel='noreferrer'
                title={t('ui.nav.followUpdatesHint')}
                className='lucky-focus-visible flex items-center gap-2.5 rounded-md px-2.5 py-2 type-body-sm text-lucky-text-secondary transition-colors hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary'
            >
                <Megaphone className='h-4 w-4 shrink-0' aria-hidden='true' />
                <span>{t('ui.nav.followUpdates')}</span>
            </a>
        </div>
    )
}

function Sidebar() {
    const { t } = useTranslation()
    const location = useLocation()
    const auth = useAuthStore()
    // Any admin role (developer, maintainer, support) sees the admin links.
    const hasAdminAccess = selectAdminRole(auth) !== null
    const { isActive, canViewModule } = useNavigation()
    const [mobileOpen, setMobileOpen] = useState(false)
    const prefersReducedMotion = useReducedMotion()

    useEffect(() => {
        setMobileOpen(false)
    }, [location.pathname])

    // Under /admin/* the admin's own sidebar takes this place, so there is
    // one level of navigation and the page keeps its full width.
    const adminArea = hasAdminAccess && isAdminPath(location.pathname)

    const sidebarContent = adminArea ? (
        <Suspense fallback={<SidebarBrand />}>
            <AdminSidebar />
        </Suspense>
    ) : (
        <div className='flex h-full flex-col'>
            <SidebarBrand />
            <NavSections
                isActive={isActive}
                canViewModule={canViewModule}
                hasAdminAccess={hasAdminAccess}
            />
            <SidebarUpdatesLink />
        </div>
    )

    return (
        <>
            <button
                type='button'
                className='lucky-focus-visible fixed left-3 top-3 z-50 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border border-lucky-border bg-lucky-bg-secondary text-lucky-text-primary transition-colors hover:bg-lucky-bg-tertiary lg:hidden'
                onClick={() => setMobileOpen(true)}
                aria-label={t('ui.nav.openMenu')}
                aria-expanded={mobileOpen}
                aria-controls='mobile-sidebar'
            >
                <Menu className='h-5 w-5' aria-hidden='true' />
            </button>

            <AnimatePresence>
                {mobileOpen && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{
                            duration: prefersReducedMotion ? 0 : 0.15,
                        }}
                        className='fixed inset-0 z-40 bg-black/50 lg:hidden'
                        onClick={() => setMobileOpen(false)}
                        aria-hidden='true'
                    />
                )}
            </AnimatePresence>

            <AnimatePresence>
                {mobileOpen && (
                    <motion.aside
                        id='mobile-sidebar'
                        initial={
                            prefersReducedMotion
                                ? { opacity: 0 }
                                : { x: '-100%' }
                        }
                        animate={
                            prefersReducedMotion ? { opacity: 1 } : { x: 0 }
                        }
                        exit={
                            prefersReducedMotion
                                ? { opacity: 0 }
                                : { x: '-100%' }
                        }
                        transition={
                            prefersReducedMotion
                                ? { duration: 0.15 }
                                : {
                                      type: 'spring',
                                      stiffness: 300,
                                      damping: 30,
                                  }
                        }
                        className='fixed inset-y-0 left-0 z-50 w-64 bg-lucky-bg-secondary border-r border-lucky-border lg:hidden'
                        aria-label={t('ui.nav.sidebar')}
                    >
                        {sidebarContent}
                    </motion.aside>
                )}
            </AnimatePresence>

            <aside
                className='hidden h-screen w-64 shrink-0 border-r border-lucky-border bg-lucky-bg-secondary lg:flex lg:sticky lg:top-0 lg:flex-col'
                aria-label={t('ui.nav.sidebar')}
            >
                {sidebarContent}
            </aside>
        </>
    )
}

export default Sidebar
