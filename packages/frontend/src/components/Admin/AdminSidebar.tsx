import { Link, NavLink, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { withAdminFilters } from '@/hooks/useAdminFilters'
import { selectAdminRole } from '@/lib/adminRole'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { adminNavFor } from './adminAccess'

/**
 * The sidebar under /admin/*, in place of the app's own: the Lucky mark, a
 * way back to the dashboard and the admin pages grouped by Monitor, Analyze
 * and Manage, filtered by role. Links keep the period and scope the reader
 * picked. Loaded on demand, so the rest of the app does not carry it.
 */
export default function AdminSidebar() {
    const { t } = useTranslation()
    const role = useAuthStore(selectAdminRole)
    const location = useLocation()
    const search = new URLSearchParams(location.search)

    return (
        <div className='flex h-full flex-col'>
            <div className='shrink-0 px-4 pb-2 pt-4'>
                <Link
                    to='/admin/overview'
                    className='lucky-focus-visible flex items-center gap-2.5 rounded-md text-lucky-text-primary transition-colors hover:text-lucky-brand-text'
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
                    <span className='rounded-full bg-lucky-brand-strong px-2 py-0.5 text-[11px] font-bold text-lucky-text-primary'>
                        {t('admin.nav.badge')}
                    </span>
                </Link>
                <Link
                    to='/'
                    data-testid='admin-back-to-dashboard'
                    className='lucky-focus-visible mt-3 flex min-h-[40px] items-center gap-2 rounded-full bg-lucky-bg-active px-4 py-2 type-body-sm font-bold text-lucky-text-primary transition-colors hover:bg-lucky-bg-tertiary'
                >
                    <ArrowLeft
                        className='h-4 w-4 shrink-0'
                        aria-hidden='true'
                    />
                    {t('admin.nav.backToDashboard')}
                </Link>
            </div>
            <nav
                aria-label={t('admin.nav.label')}
                className='scrollbar-thin flex-1 space-y-4 overflow-y-auto px-2 py-3'
            >
                {adminNavFor(role).map((group) => (
                    <div key={group.id}>
                        <p
                            className='mb-1.5 px-3 text-xs font-bold text-lucky-text-subtle'
                            aria-hidden='true'
                        >
                            {t(group.labelKey)}
                        </p>
                        <ul className='space-y-0.5' role='list'>
                            {group.items.map((item) => (
                                <li key={item.path}>
                                    <NavLink
                                        to={withAdminFilters(item.path, search)}
                                        className={({ isActive }) =>
                                            cn(
                                                'lucky-focus-visible group relative flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 type-body-sm font-bold transition-colors duration-120',
                                                isActive
                                                    ? 'bg-lucky-bg-active text-lucky-text-primary'
                                                    : 'text-lucky-text-tertiary hover:text-lucky-text-primary',
                                            )
                                        }
                                    >
                                        {({ isActive }) => (
                                            <>
                                                <item.icon
                                                    className={cn(
                                                        'h-5 w-5 shrink-0',
                                                        isActive
                                                            ? 'text-lucky-text-primary'
                                                            : 'text-lucky-text-tertiary group-hover:text-lucky-text-primary',
                                                    )}
                                                    aria-hidden='true'
                                                />
                                                <span className='truncate'>
                                                    {t(item.labelKey)}
                                                </span>
                                            </>
                                        )}
                                    </NavLink>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </nav>
        </div>
    )
}
