import { Outlet } from 'react-router-dom'
import { Eye, ShieldCheck } from 'lucide-react'
import { canViewAdmin } from '@/components/Admin/adminAccess'
import AdminGlossary from '@/components/Admin/AdminGlossary'
import Button from '@/components/ui/Button'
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

    // The admin pages are grouped in the admin sidebar (AdminSidebar, in
    // place of the app's own under /admin/*), so this is one compact row.
    return (
        <div className='space-y-4'>
            <header className='flex flex-wrap items-center gap-2'>
                <ShieldCheck
                    className='h-4 w-4 shrink-0 text-lucky-brand-text'
                    aria-hidden='true'
                />
                <h1 className='type-title text-lucky-text-primary'>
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
            <Outlet />
        </div>
    )
}
