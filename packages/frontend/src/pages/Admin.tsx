import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { Eye, ShieldCheck } from 'lucide-react'
import { adminNavFor, canViewAdmin } from '@/components/Admin/adminAccess'
import AdminGlossary from '@/components/Admin/AdminGlossary'
import Button from '@/components/ui/Button'
import { withAdminFilters } from '@/hooks/useAdminFilters'
import { cn } from '@/lib/utils'
import { selectAdminRole } from '@/lib/adminRole'
import { useAuthStore } from '@/stores/authStore'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import { useTranslation } from 'react-i18next'

export default function AdminLayout() {
    const { t } = useTranslation()
    const role = useAuthStore(selectAdminRole)
    const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
    const login = useAuthStore((state) => state.login)
    usePageMetadata({
        title: t('ui.meta.adminTitle'),
        description: t('ui.meta.adminDescription'),
    })

    if (!isAuthenticated) {
        return (
            <main className='flex flex-col items-center justify-center min-h-[64vh] gap-8 bg-lucky-bg-primary px-4'>
                <div className='flex flex-col items-center gap-4 text-center max-w-sm'>
                    <div className='p-3 rounded-lg bg-lucky-surface-elevated'>
                        <ShieldCheck
                            className='w-8 h-8 text-lucky-brand-text'
                            aria-hidden='true'
                        />
                    </div>
                    <div className='space-y-2'>
                        <h1
                            className='text-xl font-semibold text-lucky-text-primary'
                            style={{ fontFamily: 'Sora' }}
                        >
                            {t('admin.adminPanel')}
                        </h1>
                        <p
                            className='text-sm text-lucky-text-secondary'
                            style={{ fontFamily: 'Manrope' }}
                        >
                            {t('admin.signInWithDiscord')}
                        </p>
                    </div>
                </div>
                <Button onClick={login} className='w-fit'>
                    {t('ui.login.signIn')}
                </Button>
            </main>
        )
    }

    if (!canViewAdmin(role)) {
        return (
            <main className='flex flex-col items-center justify-center min-h-[64vh] gap-6 bg-lucky-bg-primary px-4'>
                <div className='flex flex-col items-center gap-4 text-center max-w-sm'>
                    <div className='p-3 rounded-lg bg-lucky-surface-elevated'>
                        <ShieldCheck
                            className='w-8 h-8 text-lucky-error-text'
                            aria-hidden='true'
                        />
                    </div>
                    <div className='space-y-2'>
                        <h1
                            className='text-xl font-semibold text-lucky-text-primary'
                            style={{ fontFamily: 'Sora' }}
                        >
                            {t('admin.accessDenied')}
                        </h1>
                        <p
                            className='text-sm text-lucky-text-secondary'
                            style={{ fontFamily: 'Manrope' }}
                        >
                            {t('admin.accessDeniedDesc')}
                        </p>
                    </div>
                </div>
            </main>
        )
    }

    return (
        <main className='min-h-screen bg-lucky-bg-primary'>
            <header className='flex flex-wrap items-center gap-3 border-b border-lucky-border bg-lucky-surface-sidebar px-4 py-3 md:px-6'>
                <ShieldCheck
                    className='h-5 w-5 shrink-0 text-lucky-brand-text'
                    aria-hidden='true'
                />
                <h1 className='type-h2 text-lucky-text-primary'>
                    {t('admin.adminPanel')}
                </h1>
                {role !== 'developer' && (
                    <span
                        className='inline-flex items-center gap-1 rounded-sm border border-lucky-border-strong bg-lucky-bg-active px-2 py-0.5 text-xs font-semibold text-lucky-text-secondary'
                        data-testid='admin-readonly-badge'
                    >
                        <Eye className='h-3 w-3' aria-hidden='true' />
                        {t(`admin.access.badge.${role}`)}
                    </span>
                )}
                <div className='ml-auto'>
                    <AdminGlossary />
                </div>
            </header>
            <div className='md:flex'>
                <AdminNav />
                <div className='min-w-0 flex-1 px-4 py-5 md:px-6'>
                    <Outlet />
                </div>
            </div>
        </main>
    )
}

/**
 * Admin sections: a grouped sidebar from md up, one scrollable row on
 * phones. Links keep the period and scope the reader picked.
 */
function AdminNav() {
    const { t } = useTranslation()
    const role = useAuthStore(selectAdminRole)
    const location = useLocation()
    const search = new URLSearchParams(location.search)
    return (
        <nav
            aria-label={t('admin.nav.label')}
            className='border-b border-lucky-border bg-lucky-surface-sidebar md:min-h-[calc(100vh-8rem)] md:w-52 md:shrink-0 md:border-b-0 md:border-r'
        >
            <div className='flex gap-1 overflow-x-auto px-2 py-2 md:flex-col md:gap-4 md:overflow-visible md:px-3 md:py-4'>
                {adminNavFor(role).map((group) => (
                    <div
                        key={group.id}
                        className='flex shrink-0 gap-1 md:flex-col md:gap-0.5'
                    >
                        <p className='hidden px-2 pb-1 type-meta text-lucky-text-tertiary md:block'>
                            {t(group.labelKey)}
                        </p>
                        {group.items.map((item) => (
                            <NavLink
                                key={item.path}
                                to={withAdminFilters(item.path, search)}
                                className={({ isActive }) =>
                                    cn(
                                        'lucky-focus-visible flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm transition-colors',
                                        isActive
                                            ? 'bg-lucky-bg-active font-semibold text-lucky-text-primary'
                                            : 'text-lucky-text-secondary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary',
                                    )
                                }
                            >
                                <item.icon
                                    className='h-4 w-4 shrink-0'
                                    aria-hidden='true'
                                />
                                {t(item.labelKey)}
                            </NavLink>
                        ))}
                    </div>
                ))}
            </div>
        </nav>
    )
}
