import { reportError } from '@/lib/sentry'
import { getLandingAddUrl } from '@/lib/discord'
import { SUPPORTED_LANGUAGES } from '@/lib/i18n'
import { readJoin, type Join } from '@/lib/joinedServer'
import { LANDING_PATHS } from '@/lib/localizedLanding'
import { JoinedIntro } from '@/components/Landing/JoinedIntro'
import { BrandIcon } from '@/components/ui/BrandIcon'
import { SUPPORT_SERVER_INVITE_URL } from '@lucky/shared/constants'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuthStore } from '@/stores/authStore'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import { motion, useReducedMotion } from 'framer-motion'
import { api } from '@/services/api'
import {
    ArrowUpRight,
    LayoutDashboard,
    Music2,
    CalendarClock,
    Gift,
    Languages,
} from 'lucide-react'

const REPO_URL = 'https://github.com/LucasSantana-Dev/Lucky'

type PublicStats = {
    servers: number
    users: number
    error: boolean
    loading: boolean
}

export default function Landing() {
    const login = useAuthStore((s) => s.login)
    const [join] = useState(() => readJoin(window.location.search))
    // A callback without a usable server link may still need a retry.
    const showInvite = !join?.guildId
    const prefersReducedMotion = useReducedMotion()
    const { t } = useTranslation()
    const [stats, setStats] = useState<PublicStats>({
        servers: 0,
        users: 0,
        error: false,
        loading: true,
    })

    useEffect(() => {
        let active = true
        const fetchStats = async () => {
            try {
                const res = await api.stats.getPublic()
                if (!active) return
                setStats({
                    servers: res.data.totalGuilds,
                    users: res.data.totalUsers,
                    error: false,
                    loading: false,
                })
            } catch (error) {
                if (!active) return
                reportError('Failed to fetch bot stats:', error, {
                    component: 'Landing',
                    action: 'fetchBotStats',
                })
                setStats((s) => ({ ...s, error: true, loading: false }))
            }
        }
        fetchStats()
        return () => {
            active = false
        }
    }, [])

    usePageMetadata({
        title: t('landing.meta.title'),
        description: t('landing.meta.description'),
    })

    return (
        <div className='lucky-shell min-h-screen dark text-white bg-lucky-surface-canvas'>
            <TopNav onOpenDashboard={login} showInvite={showInvite} />
            <main id='main'>
                <Hero
                    join={join}
                    stats={stats}
                    prefersReducedMotion={prefersReducedMotion ?? false}
                    onOpenDashboard={login}
                />
                <FeatureGrid />
                <CommandList />
                {showInvite && <ClosingCta />}
            </main>
            <FooterSection />
        </div>
    )
}

function AddToDiscordButton({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
    const { t } = useTranslation()
    const botInviteUrl = getLandingAddUrl()
    const base =
        size === 'lg' ? 'h-11 px-5 text-base gap-2' : 'h-9 px-4 text-sm gap-1.5'
    if (!botInviteUrl) {
        return (
            <button
                disabled
                className={`inline-flex items-center justify-center rounded-full bg-lucky-border-soft font-bold text-lucky-text-muted cursor-not-allowed opacity-50 ${base}`}
                aria-label={t('ui.landing.addNotConfigured')}
            >
                {t('landing.hero.ctaPrimary')}
                <ArrowUpRight size={15} aria-hidden />
            </button>
        )
    }
    return (
        <a
            href={botInviteUrl}
            target='_blank'
            rel='noopener noreferrer'
            className={`group inline-flex items-center justify-center rounded-full bg-lucky-brand-strong font-bold text-white hover:bg-lucky-brand-deep transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas active:scale-[0.98] ${base}`}
        >
            <BrandIcon
                brand='discord'
                color='currentColor'
                className='h-5 w-5'
            />
            {t('landing.hero.ctaPrimary')}
            <ArrowUpRight
                size={15}
                className='transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5'
                aria-hidden
            />
        </a>
    )
}

/**
 * Secondary hero action for people who already have Lucky in a server: the
 * dashboard was only a small text link in the header (hidden on phones), so
 * visitors told to "open the panel" could not find it (2026-12-01).
 */
function OpenDashboardButton({ onClick }: { onClick: () => void }) {
    const { t } = useTranslation()
    return (
        <button
            type='button'
            onClick={onClick}
            className='inline-flex h-11 items-center justify-center gap-2 rounded-full bg-lucky-surface-elevated px-5 text-base font-bold text-lucky-text-strong hover:bg-lucky-surface-panel transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas active:scale-[0.98]'
        >
            <LayoutDashboard
                size={18}
                className='text-lucky-brand-text'
                aria-hidden
            />
            {t('landing.hero.ctaDashboard')}
        </button>
    )
}

type HeroProps = {
    join: Join | null
    stats: PublicStats
    prefersReducedMotion: boolean
    onOpenDashboard: () => void
}

function Hero({
    join,
    stats,
    prefersReducedMotion,
    onOpenDashboard,
}: HeroProps) {
    const { t, i18n } = useTranslation()
    const locale = i18n.resolvedLanguage ?? i18n.language

    const animProps = prefersReducedMotion
        ? {}
        : {
              initial: { opacity: 0, y: 16 },
              animate: { opacity: 1, y: 0 },
              transition: { duration: 0.55, ease: [0.16, 1, 0.3, 1] as const },
          }

    return (
        <section className='relative px-4 py-14 md:py-20 md:px-8'>
            <div className='relative mx-auto grid max-w-6xl gap-12 lg:grid-cols-[1.1fr_1fr] lg:items-center'>
                <motion.div className='min-w-0' {...animProps}>
                    <div className='mb-6 flex items-center gap-3'>
                        <img
                            src='/lucky-logo-128.webp'
                            alt='Lucky'
                            width='64'
                            height='64'
                            className='h-14 w-14 md:h-16 md:w-16 rounded-full'
                            loading='eager'
                            decoding='async'
                            fetchPriority='high'
                        />
                        <p className='rounded-full bg-lucky-brand-deep px-3 py-1 text-sm font-bold text-lucky-text-strong'>
                            {t('landing.hero.eyebrow')}
                        </p>
                    </div>
                    {join ? (
                        <JoinedIntro guildId={join.guildId} />
                    ) : (
                        <>
                            <h1 className='mb-6 max-w-[16ch] text-[clamp(2rem,8vw,4.4rem)] font-extrabold leading-[1.05] tracking-[-0.02em] [word-spacing:0.05em] text-balance text-lucky-text-strong break-words'>
                                <span className='block'>
                                    {t('landing.hero.headlineLine1')}
                                </span>
                                <span className='block text-lucky-brand-text'>
                                    {t('landing.hero.headlineLine2')}
                                </span>
                            </h1>
                            <p className='mb-8 max-w-[52ch] text-base text-lucky-text-body leading-relaxed md:text-lg'>
                                {t('landing.hero.subtitle')}
                            </p>
                            <div className='flex flex-col gap-3 sm:flex-row sm:items-center'>
                                <AddToDiscordButton />
                                <OpenDashboardButton
                                    onClick={onOpenDashboard}
                                />
                            </div>
                            <p className='mt-3 max-w-[52ch] text-sm text-lucky-text-muted'>
                                {t('landing.hero.dashboardHint')}
                            </p>
                        </>
                    )}
                    <div className='mt-6'>
                        <HeroStats stats={stats} locale={locale} />
                    </div>
                </motion.div>

                <motion.div
                    className='min-w-0'
                    {...(prefersReducedMotion
                        ? {}
                        : {
                              initial: { opacity: 0, y: 24 },
                              animate: { opacity: 1, y: 0 },
                              transition: {
                                  duration: 0.6,
                                  delay: 0.12,
                                  ease: [0.16, 1, 0.3, 1] as const,
                              },
                          })}
                >
                    <NowPlayingCard />
                </motion.div>
            </div>
        </section>
    )
}

function HeroStats({ stats, locale }: { stats: PublicStats; locale: string }) {
    const { t } = useTranslation()
    const fmt = (n: number) => n.toLocaleString(locale)
    const show = (n: number) => (stats.loading ? '…' : fmt(n))
    if (stats.error) return null
    return (
        <dl className='flex items-center gap-5 text-sm'>
            <div className='flex items-baseline gap-1.5'>
                <dd className='font-semibold tabular-nums text-lucky-text-strong'>
                    {show(stats.servers)}
                </dd>
                <dt className='text-lucky-text-muted'>
                    {t('landing.stats.servers')}
                </dt>
            </div>
            <div className='flex items-baseline gap-1.5'>
                <dd className='font-semibold tabular-nums text-lucky-text-strong'>
                    {show(stats.users)}
                </dd>
                <dt className='text-lucky-text-muted'>
                    {t('landing.stats.users')}
                </dt>
            </div>
        </dl>
    )
}

function NowPlayingCard() {
    const { t } = useTranslation()
    return (
        <figure className='mx-auto w-full max-w-sm overflow-hidden rounded-xl bg-lucky-surface-sidebar shadow-[0_16px_40px_rgb(0_0_0/0.45)]'>
            <header className='flex items-center justify-between gap-3 px-4 py-3'>
                <span className='inline-flex items-center gap-2 text-sm font-bold text-lucky-text-strong'>
                    <span
                        className='h-2 w-2 rounded-full bg-lucky-success'
                        aria-hidden
                    />
                    {t('landing.nowPlaying.label')}
                </span>
                <span className='text-sm text-lucky-text-muted'>#música</span>
            </header>
            <img
                src='/lucky-play-demo.webp'
                alt={t('landing.nowPlaying.alt')}
                width='510'
                height='672'
                loading='eager'
                fetchPriority='high'
                className='block h-auto w-full'
            />
            <figcaption className='px-4 py-3 text-sm text-lucky-text-body'>
                {t('landing.nowPlaying.caption')}
            </figcaption>
        </figure>
    )
}

function FeatureGrid() {
    const { t } = useTranslation()
    const features = [
        { key: 'music', icon: Music2 },
        { key: 'recap', icon: CalendarClock },
        { key: 'free', icon: Gift },
        { key: 'languages', icon: Languages },
    ] as const

    return (
        <section className='border-t border-lucky-border-soft px-4 py-20 md:px-8'>
            <div className='mx-auto max-w-6xl'>
                <div className='mb-10 max-w-2xl'>
                    <h2 className='mb-3 text-3xl font-extrabold tracking-[-0.015em] [word-spacing:0.05em] text-balance text-lucky-text-strong md:text-4xl'>
                        {t('landing.features.heading')}
                    </h2>
                    <p className='text-base text-lucky-text-body leading-relaxed'>
                        {t('landing.features.subheading')}
                    </p>
                </div>
                <ul className='grid gap-3 md:grid-cols-2'>
                    {features.map(({ key, icon: Icon }) => (
                        <li
                            key={key}
                            className='rounded-xl bg-lucky-surface-sidebar transition-colors hover:bg-lucky-surface-panel'
                        >
                            <article className='flex h-full gap-4 p-6 md:p-7'>
                                <span className='flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-lucky-brand-deep text-lucky-text-strong'>
                                    <Icon size={20} aria-hidden />
                                </span>
                                <div className='min-w-0'>
                                    <h3 className='mb-2 text-lg font-bold text-lucky-text-strong'>
                                        {t(
                                            `landing.features.items.${key}.title`,
                                        )}
                                    </h3>
                                    <p className='text-sm text-lucky-text-body leading-relaxed'>
                                        {t(
                                            `landing.features.items.${key}.description`,
                                        )}
                                    </p>
                                </div>
                            </article>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    )
}

function ClosingCta() {
    const { t } = useTranslation()
    return (
        <section className='border-t border-lucky-border-soft bg-lucky-brand-strong px-4 py-16 md:px-8'>
            <div className='mx-auto flex max-w-6xl flex-col items-start gap-6 md:flex-row md:items-center md:justify-between'>
                <div className='max-w-xl'>
                    <h2 className='mb-2 text-2xl font-extrabold tracking-[-0.01em] [word-spacing:0.04em] text-balance text-white md:text-3xl'>
                        {t('landing.closing.heading')}
                    </h2>
                    <p className='text-sm text-white/80 md:text-base'>
                        {t('landing.closing.subheading')}
                    </p>
                </div>
                <ClosingButton />
            </div>
        </section>
    )
}

function ClosingButton() {
    const { t } = useTranslation()
    const botInviteUrl = getLandingAddUrl()
    if (!botInviteUrl) return null
    return (
        <a
            href={botInviteUrl}
            target='_blank'
            rel='noopener noreferrer'
            className='inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-lucky-accent px-5 font-semibold text-lucky-surface-canvas hover:bg-lucky-accent-soft transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-brand-strong'
        >
            {t('landing.hero.ctaPrimary')}
            <ArrowUpRight size={15} aria-hidden />
        </a>
    )
}

function TopNav({
    onOpenDashboard,
    showInvite,
}: {
    onOpenDashboard: () => void
    showInvite: boolean
}) {
    const { t } = useTranslation()
    const botInviteUrl = getLandingAddUrl()
    return (
        <header className='sticky top-0 z-30 bg-lucky-surface-canvas/85 backdrop-blur supports-[backdrop-filter]:bg-lucky-surface-canvas/65'>
            <div className='mx-auto flex h-14 max-w-6xl items-center justify-between px-4 md:px-8'>
                <a
                    href='/'
                    className='inline-flex items-center gap-2 text-lucky-text-strong hover:text-lucky-brand-text transition-colors'
                >
                    <img
                        src='/lucky-logo-128.webp'
                        alt='Lucky'
                        width='28'
                        height='28'
                        className='h-7 w-7 rounded-full'
                        loading='eager'
                    />
                    <span className='font-mono text-sm font-semibold tracking-tight'>
                        lucky<span className='text-lucky-brand-text'>.</span>
                    </span>
                </a>
                <nav className='flex items-center gap-1 sm:gap-1.5 text-sm font-bold text-lucky-text-muted min-w-0'>
                    <a
                        href='/docs'
                        className='hidden sm:inline-flex items-center rounded-full px-3 py-1.5 hover:text-lucky-text-strong transition-colors'
                    >
                        {t('ui.landing.navDocs')}
                    </a>
                    <button
                        type='button'
                        onClick={onOpenDashboard}
                        className='inline-flex items-center gap-1.5 rounded-full bg-lucky-surface-elevated px-3 py-1.5 font-bold text-lucky-text-strong hover:bg-lucky-surface-panel transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas whitespace-nowrap'
                    >
                        <LayoutDashboard
                            size={13}
                            className='text-lucky-brand-text'
                            aria-hidden
                        />
                        <span className='xs:hidden'>
                            {t('ui.landing.navDashboard')}
                        </span>
                        <span className='hidden xs:inline'>
                            {t('ui.landing.navDashboardLong')}
                        </span>
                    </button>
                    {!showInvite ? null : botInviteUrl ? (
                        <a
                            href={botInviteUrl}
                            target='_blank'
                            rel='noopener noreferrer'
                            aria-label={t('ui.landing.add')}
                            className='ml-1 inline-flex items-center gap-1 rounded-full bg-lucky-brand-strong px-3 py-1.5 sm:px-4 font-bold text-white hover:bg-lucky-brand-deep transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus focus-visible:ring-offset-2 focus-visible:ring-offset-lucky-surface-canvas whitespace-nowrap'
                        >
                            <span className='xs:hidden' aria-hidden>
                                {t('ui.landing.navAdd')}
                            </span>
                            <span className='hidden xs:inline' aria-hidden>
                                {t('ui.landing.navAddLong')}
                            </span>{' '}
                            <ArrowUpRight size={12} aria-hidden />
                        </a>
                    ) : (
                        <button
                            disabled
                            className='ml-1 inline-flex items-center gap-1 rounded-full bg-lucky-border-soft px-3 py-1.5 sm:px-4 font-bold text-lucky-text-muted cursor-not-allowed opacity-50 whitespace-nowrap'
                            aria-label={t('ui.landing.addNotConfigured')}
                        >
                            <span className='xs:hidden' aria-hidden>
                                {t('ui.landing.navAdd')}
                            </span>
                            <span className='hidden xs:inline' aria-hidden>
                                {t('ui.landing.navAddLong')}
                            </span>{' '}
                            <ArrowUpRight size={12} aria-hidden />
                        </button>
                    )}
                </nav>
            </div>
        </header>
    )
}

function CommandList() {
    const { t } = useTranslation()
    const rows = [
        'play',
        'autoplay',
        'queue',
        'skip',
        'lyrics',
        'recap',
        '247',
    ] as const

    const kindColor: Record<string, string> = {
        music: 'text-lucky-brand-text bg-lucky-brand/10 border-lucky-brand/30',
        música: 'text-lucky-brand-text bg-lucky-brand/10 border-lucky-brand/30',
    }

    return (
        <section className='border-t border-lucky-border-soft bg-lucky-surface-sidebar px-4 py-20 md:px-8'>
            <div className='mx-auto max-w-4xl'>
                <h2 className='mb-8 max-w-2xl text-balance text-2xl font-extrabold tracking-[-0.01em] [word-spacing:0.04em] text-lucky-text-strong md:text-3xl'>
                    {t('landing.commands.heading')}
                </h2>
                <ul className='overflow-hidden rounded-xl bg-lucky-surface-canvas'>
                    {rows.map((key, idx) => {
                        const name = t(`landing.commands.rows.${key}.name`)
                        const desc = t(
                            `landing.commands.rows.${key}.description`,
                        )
                        const kbd = t(`landing.commands.rows.${key}.kbd`)
                        return (
                            <li
                                key={key}
                                className={`group flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4 px-4 py-3.5 transition-colors hover:bg-lucky-surface-panel md:px-5 ${
                                    idx > 0
                                        ? 'border-t border-lucky-border-soft'
                                        : ''
                                }`}
                            >
                                <div className='flex items-center justify-between gap-2 sm:contents'>
                                    <code className='shrink-0 font-mono text-sm font-semibold text-lucky-text-strong sm:w-[120px] md:w-[140px]'>
                                        {name}
                                    </code>
                                    <span
                                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold sm:order-last ${
                                            kindColor[kbd] ??
                                            'text-lucky-text-muted bg-lucky-surface-elevated border-lucky-border-soft'
                                        }`}
                                    >
                                        {kbd}
                                    </span>
                                </div>
                                <p className='min-w-0 flex-1 text-sm text-lucky-text-body sm:truncate'>
                                    {desc}
                                </p>
                            </li>
                        )
                    })}
                </ul>
                <p className='mt-4 text-sm text-lucky-text-muted'>
                    {t('landing.commands.more')}
                </p>
            </div>
        </section>
    )
}

function FooterSection() {
    const { t } = useTranslation()
    return (
        <footer className='border-t border-lucky-border-soft px-4 py-12 md:px-8'>
            <div className='mx-auto max-w-6xl'>
                <div className='grid grid-cols-1 gap-10 md:grid-cols-[1.4fr_1fr_1fr] md:gap-12'>
                    <div className='space-y-3'>
                        <div className='inline-flex items-baseline gap-1.5 font-mono text-sm font-semibold text-lucky-text-strong'>
                            lucky
                            <span className='text-lucky-brand-text'>.</span>
                        </div>
                        <p className='max-w-xs text-sm text-lucky-text-muted'>
                            {t('landing.footer.tagline')}
                        </p>
                    </div>
                    <FooterColumn
                        heading={t('landing.footer.links')}
                        links={[
                            {
                                href: REPO_URL,
                                label: t('landing.footer.github'),
                                external: true,
                            },
                            {
                                href: '/music',
                                label: t('landing.footer.dashboard'),
                            },
                            { href: '/docs', label: t('landing.footer.docs') },
                            {
                                href: '/changelog',
                                label: t('landing.footer.changelog'),
                            },
                        ]}
                    />
                    <FooterColumn
                        heading={t('landing.footer.support')}
                        links={[
                            {
                                href: SUPPORT_SERVER_INVITE_URL,
                                label: t('landing.footer.discord'),
                                external: true,
                            },
                            {
                                href: '/terms',
                                label: t('landing.footer.terms'),
                            },
                            {
                                href: '/privacy',
                                label: t('landing.footer.privacy'),
                            },
                        ]}
                    />
                </div>
                <LanguageLinks />
                <div className='mt-6 flex flex-col items-start justify-between gap-3 border-t border-lucky-border-soft pt-6 md:flex-row md:items-center'>
                    <p className='text-xs text-lucky-text-muted'>
                        {t('landing.footer.copyright')}
                    </p>
                    <p className='text-xs text-lucky-text-muted'>
                        {t('landing.footer.supportCopy')}
                    </p>
                </div>
            </div>
        </footer>
    )
}

/**
 * The landing in each language. Real links, so search engines find `/pt` and
 * `/es`; a plain click changes the language in place.
 */
function LanguageLinks() {
    const { t, i18n } = useTranslation()
    const active = i18n.resolvedLanguage ?? i18n.language
    return (
        <nav
            aria-label={t('common.language')}
            className='mt-10 flex flex-wrap gap-x-5 gap-y-2'
        >
            {SUPPORTED_LANGUAGES.map((lng) => (
                <a
                    key={lng}
                    href={LANDING_PATHS[lng]}
                    lang={lng}
                    hrefLang={lng}
                    aria-current={lng === active ? 'true' : undefined}
                    onClick={(event) => {
                        // A new tab or window follows the link itself.
                        if (event.ctrlKey || event.metaKey || event.shiftKey)
                            return
                        event.preventDefault()
                        void i18n.changeLanguage(lng)
                    }}
                    className='rounded text-sm text-lucky-text-muted transition-colors hover:text-lucky-text-strong aria-[current]:font-bold aria-[current]:text-lucky-text-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lucky-focus'
                >
                    {t(`languages.${lng}`)}
                </a>
            ))}
        </nav>
    )
}

function FooterColumn({
    heading,
    links,
}: {
    heading: string
    links: Array<{ href: string; label: string; external?: boolean }>
}) {
    return (
        <div>
            <h2 className='mb-4 text-sm font-bold text-lucky-text-strong'>
                {heading}
            </h2>
            <ul className='space-y-2.5'>
                {links.map(({ href, label, external }) => (
                    <li key={href}>
                        <a
                            href={href}
                            {...(external
                                ? { target: '_blank', rel: 'noreferrer' }
                                : {})}
                            className='inline-flex items-center gap-1 text-sm text-lucky-text-muted hover:text-lucky-brand-text transition-colors'
                        >
                            {label}
                            {external ? (
                                <ArrowUpRight size={11} aria-hidden />
                            ) : null}
                        </a>
                    </li>
                ))}
            </ul>
        </div>
    )
}
