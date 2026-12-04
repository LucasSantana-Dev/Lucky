import { NavLink, Outlet } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { ADMIN_TABS } from '@/components/Admin/adminTabs'
import Button from '@/components/ui/Button'
import { useAuthStore } from '@/stores/authStore'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import { useTranslation } from 'react-i18next'

export default function AdminLayout() {
    const { t } = useTranslation()
    const isDeveloper = useAuthStore((state) => state.isDeveloper)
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

    if (!isDeveloper) {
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
        <main className='bg-lucky-bg-primary min-h-screen'>
            <header className='border-b border-lucky-border bg-lucky-surface-sidebar px-4 md:px-6 pt-4'>
                <div className='flex items-center gap-3'>
                    <ShieldCheck
                        className='w-6 h-6 text-lucky-brand-text flex-shrink-0'
                        aria-hidden='true'
                    />
                    <h1
                        className='text-lg font-semibold text-lucky-text-primary'
                        style={{ fontFamily: 'Sora' }}
                    >
                        {t('admin.adminPanel')}
                    </h1>
                </div>
                <nav
                    aria-label={t('admin.tabs.label')}
                    className='-mb-px mt-3 flex gap-1 overflow-x-auto'
                >
                    {ADMIN_TABS.map((tab) => (
                        <NavLink
                            key={tab.path}
                            to={tab.path}
                            className={({ isActive }) =>
                                `lucky-focus-visible flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-sm transition-colors ${
                                    isActive
                                        ? 'border-lucky-brand text-lucky-text-primary'
                                        : 'border-transparent text-lucky-text-secondary hover:text-lucky-text-primary'
                                }`
                            }
                        >
                            <tab.icon className='h-4 w-4' aria-hidden='true' />
                            {t(tab.labelKey)}
                        </NavLink>
                    ))}
                </nav>
            </header>
            <div className='px-4 md:px-6 py-6'>
                <Outlet />
            </div>
        </main>
    )
}
