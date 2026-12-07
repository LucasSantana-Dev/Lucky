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
            <div className='shrink-0 border-b border-lucky-border px-4 pb-3 pt-4'>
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
                    <span className='rounded-sm border border-lucky-border-strong px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-lucky-text-tertiary'>
                        {t('admin.nav.badge')}
                    </span>
                </Link>
                <Link
                    to='/'
                    data-testid='admin-back-to-dashboard'
                    className='lucky-focus-visible mt-3 flex min-h-[36px] items-center gap-2 rounded-md border border-lucky-border bg-lucky-bg-tertiary px-2.5 py-1.5 type-body-sm font-medium text-lucky-text-secondary transition-colors hover:border-lucky-border-strong hover:text-lucky-text-primary'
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
                            className='mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-lucky-text-subtle'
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
                                                'lucky-focus-visible group relative flex min-h-[38px] items-center gap-2.5 rounded-md px-2.5 py-2 type-body-sm font-medium transition-colors duration-120',
                                                isActive
                                                    ? 'bg-lucky-bg-active text-lucky-text-primary'
                                                    : 'text-lucky-text-tertiary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary',
                                            )
                                        }
                                    >
                                        {({ isActive }) => (
                                            <>
                                                <span
                                                    className={cn(
                                                        'absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r',
                                                        isActive
                                                            ? 'bg-lucky-brand'
                                                            : 'bg-transparent',
                                                    )}
                                                    aria-hidden='true'
                                                />
                                                <item.icon
                                                    className={cn(
                                                        'h-4 w-4 shrink-0',
                                                        isActive
                                                            ? 'text-lucky-brand-text'
                                                            : 'text-lucky-text-subtle group-hover:text-lucky-text-tertiary',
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
