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
import LinkResultToast from './components/LinkResultToast/LinkResultToast'
import EmptyState from './components/ui/EmptyState'
import { hasModuleAccess } from './lib/rbac'
import FeatureFlagGuard from './components/FeatureFlagGuard'
import AdminGuard from './components/Admin/AdminGuard'
import type { AdminPageId } from './components/Admin/adminAccess'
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

// Signed-in shell only: kept out of the entry so public pages skip its code.
const Layout = lazy(() => import('./components/Layout/Layout'))
const LandingPage = lazy(() => import('./pages/Landing'))
const LocalizedLandingPage = lazy(() => import('./pages/LocalizedLanding'))
const StatsPage = lazy(() => import('./pages/Stats'))
const LoginPage = lazy(() => import('./pages/Login'))
const ServersPage = lazy(() => import('./pages/ServersPage'))
const DashboardPage = lazy(() => import('./pages/DashboardOverview'))
const FeaturesPage = lazy(() => import('./pages/Features'))
const AdminLayout = lazy(() => import('./pages/Admin'))
const AdminOverviewPage = lazy(() => import('./pages/admin/AdminOverview'))
const AdminLivePage = lazy(() => import('./pages/admin/AdminLive'))
const AdminServersPage = lazy(() => import('./pages/admin/AdminServers'))
const AdminServerDetailPage = lazy(
    () => import('./pages/admin/AdminServerDetail'),
)
const AdminCommandsPage = lazy(() => import('./pages/admin/AdminCommands'))
const AdminAcquisitionPage = lazy(
    () => import('./pages/admin/AdminAcquisition'),
)
const AdminSystemPage = lazy(() => import('./pages/admin/AdminSystem'))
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
    '/stats',
    '/add',
    '/l',
    '/pt',
    '/es',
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
    '/admin/overview',
    '/admin/live',
    '/admin/operations',
    '/admin/servers',
    '/admin/servers/:guildId',
    '/admin/commands',
    '/admin/acquisition',
    '/admin/system',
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

/** An admin page behind the role matrix (components/Admin/adminAccess.ts). */
function adminRoute(page: AdminPageId, element: ReactNode) {
    return <AdminGuard page={page}>{element}</AdminGuard>
}

/** Redirect inside /admin that keeps the query (period, scope). */
function AdminRedirect({ to }: Readonly<{ to: string }>) {
    const { search } = useLocation()
    return <Navigate to={`${to}${search}`} replace />
}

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
                <Route index element={<AdminRedirect to='/admin/overview' />} />
                <Route
                    path='/admin/operations'
                    element={<AdminRedirect to='/admin/live' />}
                />
                <Route
                    path='/admin/overview'
                    element={adminRoute('overview', <AdminOverviewPage />)}
                />
                <Route
                    path='/admin/live'
                    element={adminRoute('live', <AdminLivePage />)}
                />
                <Route
                    path='/admin/servers'
                    element={adminRoute('servers', <AdminServersPage />)}
                />
                <Route
                    path='/admin/servers/:guildId'
                    element={adminRoute('servers', <AdminServerDetailPage />)}
                />
                <Route
                    path='/admin/commands'
                    element={adminRoute('commands', <AdminCommandsPage />)}
                />
                <Route
                    path='/admin/acquisition'
                    element={adminRoute(
                        'acquisition',
                        <AdminAcquisitionPage />,
                    )}
                />
                <Route
                    path='/admin/support'
                    element={adminRoute('support', <AdminSupportPage />)}
                />
                <Route
                    path='/admin/flags'
                    element={adminRoute('flags', <AdminFlagsPage />)}
                />
                <Route
                    path='/admin/system'
                    element={adminRoute('system', <AdminSystemPage />)}
                />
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
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('moderation', <ModerationPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/automod'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('moderation', <AutoModPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/logs'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('moderation', <ServerLogsPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/automessages'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('automation', <AutoMessagesPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/embed-builder'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('automation', <EmbedBuilderPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/reaction-roles'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('automation', <ReactionRolesPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/role-groups'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('automation', <RoleGroupsPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/roles'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('settings', <RolesPage />)}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/guild-automation'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute(
                            'settings',
                            <GuildAutomationPage />,
                            'manage',
                        )}
                    </FeatureFlagGuard>
                }
            />
            <Route
                path='/levels'
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('settings', <LevelsPage />)}
                    </FeatureFlagGuard>
                }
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
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute(
                            'integrations',
                            <TwitchNotificationsPage />,
                        )}
                    </FeatureFlagGuard>
                }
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
                element={
                    <FeatureFlagGuard flag='MANAGEMENT_SUITE'>
                        {guardedRoute('moderation', <BatchJobsPage />)}
                    </FeatureFlagGuard>
                }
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
            <Route path='/docs/:slug' element={<DocsPage />} />
            <Route path='/changelog' element={<ChangelogPage />} />
            <Route path='/support' element={<SupportPage />} />
            <Route path='/stats' element={<StatsPage />} />
            <Route path='/pt' element={<LocalizedLandingPage />} />
            <Route path='/es' element={<LocalizedLandingPage />} />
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
                <Suspense fallback={<PageLoader />}>
                    <Layout>
                        <ErrorBoundary key={location.pathname}>
                            <Suspense fallback={<PageLoader />}>
                                <AuthenticatedRoutes />
                            </Suspense>
                        </ErrorBoundary>
                    </Layout>
                </Suspense>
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
