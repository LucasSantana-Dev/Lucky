import { ShieldCheck, Zap, BarChart2 } from 'lucide-react'
import { useReducedMotion } from 'framer-motion'
import { useTranslation } from 'react-i18next'
import BrandButton from '@/components/ui/BrandButton'
import LanguageSwitcher from '@/components/ui/LanguageSwitcher'
import { useAuthStore } from '@/stores/authStore'
import { useAuthRedirect } from '@/hooks/useAuthRedirect'
import { usePageMetadata } from '@/hooks/usePageMetadata'

export default function LoginPage() {
    const isLoading = useAuthStore((state) => state.isLoading)
    const login = useAuthStore((state) => state.login)
    const prefersReducedMotion = useReducedMotion()
    const { t } = useTranslation()

    useAuthRedirect()
    usePageMetadata({
        title: t('login.meta.title'),
        description: t('login.meta.description'),
    })

    const sectionStyle = prefersReducedMotion
        ? {}
        : { animationFillMode: 'both' as const }

    const sectionClass = prefersReducedMotion
        ? 'space-y-6'
        : 'space-y-6 animate-[fade-up_0.4s_ease-out]'

    const cardStyle = prefersReducedMotion
        ? {}
        : { animationDelay: '100ms', animationFillMode: 'both' as const }

    const badges = [
        { icon: ShieldCheck, labelKey: 'login.badges.oauthSecured' },
        { icon: Zap, labelKey: 'login.badges.fastSetup' },
        { icon: BarChart2, labelKey: 'login.badges.liveControls' },
    ] as const

    return (
        <div className='min-h-screen bg-lucky-bg-primary flex flex-col relative'>
            <div className='absolute top-6 right-6 z-20'>
                <LanguageSwitcher />
            </div>

            <div className='flex-1 flex items-center justify-center px-4 py-16'>
                <div className='w-full max-w-md'>
                    <div className={sectionClass} style={sectionStyle}>
                        <div className='flex items-center gap-3 mb-8'>
                            <img
                                src='/lucky-logo-128.webp'
                                alt='Lucky'
                                className='h-12 w-12 rounded-lg object-cover border border-lucky-border'
                            />
                            <h1
                                className='text-2xl font-bold text-lucky-text-primary'
                                style={{
                                    fontFamily: 'var(--font-lucky-display)',
                                }}
                            >
                                Lucky
                            </h1>
                        </div>

                        <div className='space-y-3'>
                            <h2 className='text-2xl font-bold text-lucky-text-primary'>
                                {t('login.headline')}
                            </h2>
                            <p className='text-sm text-lucky-text-secondary'>
                                {t('login.description')}
                            </p>
                        </div>
                    </div>

                    <section
                        className='surface-panel mt-8 p-8 space-y-6'
                        style={cardStyle}
                    >
                        <div className='space-y-4'>
                            <h3 className='text-lg font-semibold text-lucky-text-primary'>
                                {t('ui.login.dashboardTitle')}
                            </h3>
                            <div className='grid grid-cols-3 gap-4'>
                                <div className='text-center'>
                                    <p className='text-2xl font-bold text-lucky-brand-text'>
                                        32+
                                    </p>
                                    <p className='text-xs text-lucky-text-tertiary mt-1'>
                                        {t('ui.login.statModules')}
                                    </p>
                                </div>
                                <div className='text-center'>
                                    <p className='text-2xl font-bold text-lucky-brand-text'>
                                        100+
                                    </p>
                                    <p className='text-xs text-lucky-text-tertiary mt-1'>
                                        {t('ui.login.statCommands')}
                                    </p>
                                </div>
                                <div className='text-center'>
                                    <p className='text-2xl font-bold text-lucky-brand-text'>
                                        24/7
                                    </p>
                                    <p className='text-xs text-lucky-text-tertiary mt-1'>
                                        {t('ui.login.statUptime')}
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className='space-y-2'>
                            <p className='text-xs uppercase tracking-wider text-lucky-text-tertiary'>
                                {t('login.authentication')}
                            </p>
                            <h3 className='text-xl font-semibold text-lucky-text-primary'>
                                {t('login.signInWithDiscord')}
                            </h3>
                            <p className='text-xs text-lucky-text-secondary'>
                                {t('login.permissionsNote')}
                            </p>
                        </div>

                        <BrandButton
                            brand='discord'
                            onClick={login}
                            loading={isLoading}
                            size='lg'
                            className='w-full rounded-lg'
                        >
                            {isLoading
                                ? t('login.connecting')
                                : t('login.loginButton')}
                        </BrandButton>

                        <div className='space-y-3 pt-2'>
                            {badges.map(({ icon: Icon, labelKey }) => (
                                <div
                                    key={labelKey}
                                    className='flex items-center gap-3 p-3 rounded-lg border border-lucky-border bg-lucky-bg-primary/40'
                                >
                                    <Icon className='h-4 w-4 text-lucky-brand-text flex-shrink-0' />
                                    <p className='text-xs text-lucky-text-secondary'>
                                        {t(labelKey)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </section>

                    <div className='mt-8 space-y-3 text-center'>
                        <nav
                            className='flex items-center justify-center gap-3'
                            aria-label={t('ui.login.legalLinks')}
                        >
                            <a
                                href='/terms'
                                className='text-xs text-lucky-text-tertiary underline-offset-2 hover:underline hover:text-lucky-text-secondary transition-colors'
                            >
                                {t('landing.footer.terms')}
                            </a>
                            <span
                                className='text-lucky-border'
                                aria-hidden='true'
                            >
                                ·
                            </span>
                            <a
                                href='/privacy'
                                className='text-xs text-lucky-text-tertiary underline-offset-2 hover:underline hover:text-lucky-text-secondary transition-colors'
                            >
                                {t('landing.footer.privacy')}
                            </a>
                        </nav>
                        <p className='text-xs text-lucky-text-disabled'>
                            {t('login.copyright')}
                        </p>
                    </div>
                </div>
            </div>
        </div>
    )
}
