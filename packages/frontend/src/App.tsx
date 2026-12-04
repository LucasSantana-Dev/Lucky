import {
    Suspense,
    lazy,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ShieldAlert, Loader2 } from 'lucide-react'
import ErrorBoundary from '@/components/ErrorBoundary'
import { useAuthStore } from './stores/authStore'
import { useGuildStore } from './stores/guildStore'
import Layout from './components/Layout/Layout'
import LinkResultToast from './components/LinkResultToast/LinkResultToast'
import EmptyState from './components/ui/EmptyState'
import { hasModuleAccess } from './lib/rbac'
import FeatureFlagGuard from './components/FeatureFlagGuard'
import {
    clearPostLoginPath,
    peekPostLoginPath,
    rememberPostLoginPath,
} from './lib/postLoginPath'
import type { AccessMode, ModuleKey } from './types'

function PageLoader() {
    const { t } = useTranslation()
    return (
        <div className='min-h-screen bg-lucky-bg-primary flex items-center justify-center'>
            <div
                className='flex flex-col items-center gap-4'
                role='status'
                aria-label={t('common.loading')}
                aria-live='polite'
            >
                <Loader2 className='w-10 h-10 text-primary animate-spin' />
                <p className='text-lucky-text-secondary'>
                    {t('common.loading')}
                </p>
            </div>
        </div>
    )
}

const LandingPage = lazy(() => import('./pages/Landing'))
const LoginPage = lazy(() => import('./pages/Login'))
const ServersPage = lazy(() => import('./pages/ServersPage'))
const DashboardPage = lazy(() => import('./pages/DashboardOverview'))
const FeaturesPage = lazy(() => import('./pages/Features'))
const AdminLayout = lazy(() => import('./pages/Admin'))
const AdminOperationsPage = lazy(() => import('./pages/admin/AdminOperations'))
const AdminServersPage = lazy(() => import('./pages/admin/AdminServers'))
const AdminFlagsPage = lazy(() => import('./pages/admin/AdminFlags'))
const ConfigPage = lazy(() => import('./pages/Config'))
const ModerationPage = lazy(() => import('./pages/Moderation'))
const AutoModPage = lazy(() => import('./pages/AutoMod'))
const ServerLogsPage = lazy(() => import('./pages/ServerLogs'))
const MusicPage = lazy(() => import('./pages/Music'))
const ServerSettingsPage = lazy(() => import('./pages/ServerSettings'))
const AutoMessagesPage = lazy(() => import('./pages/AutoMessages'))
const EmbedBuilderPage = lazy(() => import('./pages/EmbedBuilder'))
const ReactionRolesPage = lazy(() => import('./pages/ReactionRoles'))
const GuildAutomationPage = lazy(() => import('./pages/GuildAutomation'))
const LevelsPage = lazy(() => import('./pages/Levels'))
const TrackHistoryPage = lazy(() => import('./pages/TrackHistory'))
const ServerWeekPage = lazy(() => import('./pages/ServerWeek'))
const LyricsPage = lazy(() => import('./pages/Lyrics'))
const PreferredArtistsPage = lazy(() => import('./pages/PreferredArtists'))
const PortraitPage = lazy(() => import('./pages/Portrait'))
const TwitchNotificationsPage = lazy(
    () => import('./pages/TwitchNotifications'),
)
const RolesPage = lazy(() => import('./pages/Roles'))
const RoleGroupsPage = lazy(() => import('./pages/RoleGroups'))
const LastFmPage = lazy(() => import('./pages/LastFm'))
const SpotifyPage = lazy(() => import('./pages/Spotify'))
const BatchJobsPage = lazy(() => import('./pages/BatchJobs'))
const TermsOfServicePage = lazy(() => import('./pages/TermsOfService'))
const PrivacyPolicyPage = lazy(() => import('./pages/PrivacyPolicy'))
const DocsPage = lazy(() => import('./pages/Docs'))
const ChangelogPage = lazy(() => import('./pages/Changelog'))
const SupportPage = lazy(() => import('./pages/Support'))
const AdminSupportPage = lazy(() => import('./pages/AdminSupport'))
const AddLandingPage = lazy(() => import('./pages/AddLanding'))
const NotFoundPage = lazy(() => import('./pages/NotFound'))

const PUBLIC_PATH_PREFIXES = [
    '/terms-of-service',
    '/terms',
    '/privacy-policy',
    '/privacy',
    '/docs',
    '/changelog',
    '/support',
    '/add',
    '/l',
]

function isPublicPath(pathname: string) {
    return PUBLIC_PATH_PREFIXES.some(
        (p) => pathname === p || pathname.startsWith(`${p}/`),
    )
}

function ForbiddenModulePage({ module }: { module: ModuleKey }) {
    const { t } = useTranslation()
    const moduleLabel = t(`modules.${module}`, { defaultValue: module })
    return (
        <EmptyState
            headingLevel='h1'
            icon={<ShieldAlert className='h-10 w-10' />}
            title={t('common.accessDenied')}
            description={t('common.accessDeniedDescription', {
                module: moduleLabel,
            })}
        />
    )
}

function RouteModuleGuard({
    module,
    requiredMode = 'view',
    children,
}: {
    module: ModuleKey
    requiredMode?: AccessMode
    children: ReactNode
}) {
    const { selectedGuild, memberContext, memberContextLoading } =
        useGuildStore()

    if (!selectedGuild) {
        return <>{children}</>
    }

    const fallbackAccess = selectedGuild.effectiveAccess

    if (memberContextLoading && !fallbackAccess) {
        return <PageLoader />
    }

    const effectiveAccess = memberContext?.effectiveAccess ?? fallbackAccess

    if (!hasModuleAccess(effectiveAccess, module, requiredMode)) {
        return <ForbiddenModulePage module={module} />
    }

    return <>{children}</>
}

function guardedRoute(
    module: ModuleKey,
    element: ReactNode,
    requiredMode: AccessMode = 'view',
) {
    return (
        <RouteModuleGuard module={module} requiredMode={requiredMode}>
            {element}
        </RouteModuleGuard>
    )
}

/**
 * The dashboard root: back to the page the visitor asked for before the
 * Discord login (see postLoginPath), or the player.
 */
function DashboardHome() {
    const target = peekPostLoginPath() ?? '/music'
    useEffect(() => {
        clearPostLoginPath()
    }, [])
    return <Navigate to={target === '/' ? '/music' : target} replace />
}

/**
 * A signed-out visitor on a dashboard link goes to the login page, not the
 * marketing page, and comes back to this same page after signing in.
 */
function LoginFirst() {
    const location = useLocation()
    useEffect(() => {
        rememberPostLoginPath(`${location.pathname}${location.search}`)
    }, [location.pathname, location.search])
    return <Navigate to='/login' replace />
}

const AUTHENTICATED_PATHS = [
    '/overview',
    '/servers',
    '/features',
    '/admin',
    '/admin/operations',
    '/admin/servers',
    '/admin/flags',
    '/admin/support',
    '/config',
    '/settings',
    '/moderation',
    '/automod',
    '/logs',
    '/automessages',
    '/embed-builder',
    '/reaction-roles',
    '/role-groups',
    '/roles',
    '/guild-automation',
    '/levels',
    '/music',
    '/music/history',
    '/music/week',
    '/lyrics',
    '/music/artists',
    '/music/portrait',
    '/twitch',
    '/lastfm',
    '/spotify',
    '/batch-jobs',
]

function AuthenticatedRoutes() {
    return (
        <Routes>
            {/* The dashboard opens on the player, like a music web app. */}
            <Route path='/' element={<DashboardHome />} />
            <Route
                path='/overview'
                element={guardedRoute('overview', <DashboardPage />)}
            />
            <Route path='/servers' element={<ServersPage />} />
            <Route
                path='/features'
                element={guardedRoute('automation', <FeaturesPage />)}
            />
            <Route path='/admin' element={<AdminLayout />}>
                <Route index element={<Navigate to='operations' replace />} />
                <Route
                    path='/admin/operations'
                    element={<AdminOperationsPage />}
                />
                <Route path='/admin/servers' element={<AdminServersPage />} />
                <Route path='/admin/flags' element={<AdminFlagsPage />} />
                <Route path='/admin/support' element={<AdminSupportPage />} />
            </Route>
            <Route
                path='/config'
                element={guardedRoute('settings', <ConfigPage />)}
            />
            <Route
                path='/settings'
                element={guardedRoute('settings', <ServerSettingsPage />)}
            />
            <Route
                path='/moderation'
                element={guardedRoute('moderation', <ModerationPage />)}
            />
            <Route
                path='/automod'
                element={guardedRoute('moderation', <AutoModPage />)}
            />
            <Route
                path='/logs'
                element={guardedRoute('moderation', <ServerLogsPage />)}
            />
            <Route
                path='/automessages'
                element={guardedRoute('automation', <AutoMessagesPage />)}
            />
            <Route
                path='/embed-builder'
                element={guardedRoute('automation', <EmbedBuilderPage />)}
            />
            <Route
                path='/reaction-roles'
                element={guardedRoute('automation', <ReactionRolesPage />)}
            />
            <Route
                path='/role-groups'
                element={guardedRoute('automation', <RoleGroupsPage />)}
            />
            <Route
                path='/roles'
                element={guardedRoute('settings', <RolesPage />)}
            />
            <Route
                path='/guild-automation'
                element={guardedRoute(
                    'settings',
                    <GuildAutomationPage />,
                    'manage',
                )}
            />
            <Route
                path='/levels'
                element={guardedRoute('settings', <LevelsPage />)}
            />
            <Route
                path='/music'
                element={guardedRoute('music', <MusicPage />)}
            />
            <Route
                path='/music/week'
                element={guardedRoute('music', <ServerWeekPage />)}
            />
            <Route
                path='/music/history'
                element={guardedRoute('music', <TrackHistoryPage />)}
            />
            <Route
                path='/lyrics'
                element={guardedRoute('music', <LyricsPage />)}
            />
            <Route
                path='/music/artists'
                element={guardedRoute('music', <PreferredArtistsPage />)}
            />
            <Route
                path='/music/portrait'
                element={guardedRoute('music', <PortraitPage />)}
            />
            <Route
                path='/twitch'
                element={guardedRoute(
                    'integrations',
                    <TwitchNotificationsPage />,
                )}
            />
            <Route
                path='/lastfm'
                element={guardedRoute('integrations', <LastFmPage />)}
            />
            <Route
                path='/spotify'
                element={
                    <FeatureFlagGuard flag='SPOTIFY_INTEGRATION'>
                        {guardedRoute('integrations', <SpotifyPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/batch-jobs'
                element={guardedRoute('moderation', <BatchJobsPage />)}
            />
            <Route path='/login' element={<Navigate to='/' replace />} />
            <Route path='*' element={<NotFoundPage />} />
        </Routes>
    )
}

function PublicRoutes() {
    return (
        <Routes>
            <Route path='/terms-of-service' element={<TermsOfServicePage />} />
            <Route path='/terms' element={<TermsOfServicePage />} />
            <Route path='/privacy-policy' element={<PrivacyPolicyPage />} />
            <Route path='/privacy' element={<PrivacyPolicyPage />} />
            <Route path='/docs' element={<DocsPage />} />
            <Route path='/changelog' element={<ChangelogPage />} />
            <Route path='/support' element={<SupportPage />} />
            <Route path='/add' element={<AddLandingPage />} />
            <Route path='/l/:source' element={<AddLandingPage />} />
            <Route path='*' element={<NotFoundPage />} />
        </Routes>
    )
}

function AppContent() {
    const location = useLocation()
    const { isAuthenticated, isLoading, checkAuth } = useAuthStore()
    const [isReady, setIsReady] = useState(false)
    const initialized = useRef(false)

    useEffect(() => {
        if (initialized.current) return
        initialized.current = true

        checkAuth()
            .then(() => setIsReady(true))
            .catch(() => setIsReady(true))
    }, [checkAuth])

    if (isPublicPath(location.pathname)) {
        return (
            <>
                <ErrorBoundary>
                    <Suspense fallback={<PageLoader />}>
                        <PublicRoutes />
                    </Suspense>
                </ErrorBoundary>
            </>
        )
    }

    if (!isReady || isLoading) {
        return (
            <>
                <PageLoader />
            </>
        )
    }

    if (!isAuthenticated) {
        return (
            <>
                <ErrorBoundary>
                    <Suspense fallback={<PageLoader />}>
                        <Routes>
                            <Route path='/' element={<LandingPage />} />
                            <Route path='/login' element={<LoginPage />} />
                            {AUTHENTICATED_PATHS.map((p) => (
                                <Route
                                    key={p}
                                    path={p}
                                    element={<LoginFirst />}
                                />
                            ))}
                            <Route path='*' element={<NotFoundPage />} />
                        </Routes>
                    </Suspense>
                </ErrorBoundary>
            </>
        )
    }

    return (
        <>
            <ErrorBoundary>
                <Layout>
                    <ErrorBoundary key={location.pathname}>
                        <Suspense fallback={<PageLoader />}>
                            <AuthenticatedRoutes />
                        </Suspense>
                    </ErrorBoundary>
                </Layout>
            </ErrorBoundary>
        </>
    )
}

function App() {
    return (
        <div className='dark'>
            <LinkResultToast />
            <AppContent />
        </div>
    )
}

export default App
