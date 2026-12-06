/**
 * Single source of truth for public-route SEO metadata.
 *
 * Consumed by BOTH:
 *  - the build-time prerender step (`scripts/prerender-seo.ts`), which writes the
 *    per-route `<head>` into the served HTML so non-JS crawlers + AI answer engines
 *    (which don't execute JS as of 2026) see distinct title/description/OG; and
 *  - the runtime on public pages (Changelog / Terms / Privacy / Support call `usePageMetadata`
 *    from this map), so the live tab title can't drift from the served HTML.
 *
 * Landing is i18n-driven at runtime (`t('landing.meta.*')`); its `/` entry below is
 * the English served-HTML canonical and is kept identical to `locales/en.json`.
 * Docs has a dynamic per-`?page` runtime title; its `/docs` entry is the canonical
 * served-HTML shell. See ADR 2026-06-01-public-route-seo-rendering.
 */

export const SITE_ORIGIN = 'https://lucky.lucassantana.tech'

export interface RouteMeta {
    /** Path as routed. `'/'` is the root (and the SPA fallback for all other routes). */
    path: string
    title: string
    description: string
    /** Canonical path; defaults to `path`. Alias routes point at their primary. */
    canonical?: string
    /** Include in sitemap.xml. Aliases set this `false` to avoid duplicate-content URLs. */
    sitemap?: boolean
}

/**
 * The truly public, crawlable routes (verified against `App.tsx`: `PublicRoutes` +
 * the unauthenticated Landing). NOTE: `/features` is auth-gated (`AuthenticatedRoutes`,
 * `guardedRoute('automation', …)`) and redirects logged-out visitors to `/`, so it is
 * intentionally NOT prerendered despite issue #1131 listing it.
 */
const CORE_ROUTES: RouteMeta[] = [
    {
        path: '/',
        title: 'Lucky — Free Discord music bot with autoplay & dashboard',
        description:
            "Lucky learns your server's taste and keeps the call playing with autoplay, no DJ needed. Free to use.",
    },
    {
        path: '/docs',
        title: 'Documentation — Lucky',
        description:
            'Setup, configuration, music, moderation, and dashboard documentation for Lucky, the Discord bot.',
    },
    {
        path: '/changelog',
        title: 'Changelog · Lucky',
        description: 'Release notes and version history for Lucky.',
    },
    {
        path: '/support',
        title: 'Support · Lucky',
        description:
            'Report a problem or get help with the Lucky Discord bot and web dashboard.',
    },
    {
        path: '/terms-of-service',
        title: 'Terms of Service · Lucky',
        description:
            'Terms governing your use of the Lucky Discord bot and web dashboard.',
    },
    {
        path: '/terms',
        title: 'Terms of Service · Lucky',
        description:
            'Terms governing your use of the Lucky Discord bot and web dashboard.',
        canonical: '/terms-of-service',
        sitemap: false,
    },
    {
        path: '/privacy-policy',
        title: 'Privacy Policy · Lucky',
        description:
            'How Lucky collects, uses, and protects data for the bot and dashboard.',
    },
    {
        path: '/privacy',
        title: 'Privacy Policy · Lucky',
        description:
            'How Lucky collects, uses, and protects data for the bot and dashboard.',
        canonical: '/privacy-policy',
        sitemap: false,
    },
]

/**
 * Docs pages (`/docs/<slug>`), one indexable URL each. Slugs and titles must
 * match `PAGES` in `src/data/docsContent.tsx` (checked by routeMeta.test.ts);
 * this list stays free of React so the build-time prerender can import it.
 * `overview` is what `/docs` renders, so its canonical is `/docs`.
 */
export const DOCS_PAGES_META: Array<{
    slug: string
    title: string
    description: string
}> = [
    { slug: 'overview', title: 'Overview', description: 'What Lucky is: a free Discord music bot with autoplay that learns your server\'s taste, plus a web dashboard.' },
    { slug: 'quickstart', title: 'Quick start', description: 'Add Lucky to your Discord server and play your first song in under a minute.' },
    { slug: 'architecture', title: 'Architecture', description: 'How the Lucky Discord bot, API, dashboard, database and cache fit together.' },
    { slug: 'self-host', title: 'Self-host setup', description: 'Run your own Lucky instance with Docker Compose: requirements, Discord app setup and first boot.' },
    { slug: 'configuration', title: 'Configuration', description: 'Configure a self-hosted Lucky instance: services, ports, feature flags and defaults.' },
    { slug: 'updating', title: 'Updating & deploys', description: 'Update a self-hosted Lucky instance and roll deploys out safely.' },
    { slug: 'backups', title: 'Backups', description: 'Back up and restore the Lucky database and settings.' },
    { slug: 'troubleshooting', title: 'Troubleshooting', description: 'Fix common Lucky problems: no sound, bot not joining the voice channel, commands missing.' },
    { slug: 'music', title: 'Music & autoplay', description: 'Play music from YouTube, Spotify and SoundCloud in Discord, control the queue, and let autoplay keep the call going.' },
    { slug: 'moderation', title: 'Moderation', description: 'Moderation commands and auto-moderation in Lucky for Discord servers.' },
    { slug: 'engagement', title: 'Reaction roles & levels', description: 'Set up reaction roles and XP levels for your Discord server with Lucky.' },
    { slug: 'dashboard', title: 'Web dashboard', description: 'Control music and server settings from the Lucky web dashboard, from any browser.' },
    { slug: 'commands', title: 'Command list', description: 'Every Lucky slash command for Discord, with what it does and its options.' },
    { slug: 'permissions', title: 'Permissions', description: 'The Discord permissions Lucky needs and how dashboard access is granted.' },
    { slug: 'env', title: 'Environment variables', description: 'Environment variables for a self-hosted Lucky instance.' },
    { slug: 'integrations', title: 'Integrations', description: 'Connect Lucky to Spotify, Last.fm and Twitch.' },
    { slug: 'faq', title: 'FAQ', description: 'Answers to common questions about Lucky, the free Discord music bot.' },
]

const DOCS_META_BY_SLUG = new Map(DOCS_PAGES_META.map((d) => [d.slug, d]))

export function docsPath(slug: string): string {
    return slug === 'overview' ? '/docs' : `/docs/${slug}`
}

export function docsCanonicalUrl(slug: string): string {
    return SITE_ORIGIN + docsPath(slug)
}

/** Title and description of a docs page; unknown slugs read as a generic page. */
export function docsMetaFor(slug: string): { title: string; description: string } {
    const d = DOCS_META_BY_SLUG.get(slug)
    if (!d) {
        return {
            title: 'Documentation — Lucky',
            description: 'Documentation for Lucky, the free Discord music bot.',
        }
    }
    return { title: `${d.title} — Lucky docs`, description: d.description }
}

/** Prerendered `/docs/<slug>` routes; `/docs/overview` is an alias of `/docs`. */
export const DOCS_ROUTES: RouteMeta[] = DOCS_PAGES_META.map((d) => ({
    path: `/docs/${d.slug}`,
    ...docsMetaFor(d.slug),
    ...(d.slug === 'overview' ? { canonical: '/docs', sitemap: false } : {}),
}))

export const PUBLIC_ROUTES: RouteMeta[] = [...CORE_ROUTES, ...DOCS_ROUTES]

/** Path → metadata lookup for the runtime hook. */
export const ROUTE_META_BY_PATH: Record<string, RouteMeta> = Object.fromEntries(
    PUBLIC_ROUTES.map((r) => [r.path, r]),
)

/** Runtime title/description for a public page, from the single source of truth.
 *  Throws if the path is not a registered public route (caught at build/test time). */
export function metaFor(path: string): { title: string; description: string } {
    const m = ROUTE_META_BY_PATH[path]
    if (!m) {
        throw new Error(`routeMeta: no metadata registered for "${path}"`)
    }
    return { title: m.title, description: m.description }
}

/**
 * Dashboard/app route prefixes that should NOT be crawled (they redirect logged-out
 * visitors to `/` and only render under auth). Used to generate robots.txt disallows.
 */
export const DISALLOWED_PATHS: string[] = [
    '/api/',
    '/login',
    '/servers',
    '/admin',
    '/config',
    '/settings',
    '/features',
    '/moderation',
    '/automod',
    '/logs',
    '/automessages',
    '/embed-builder',
    '/reaction-roles',
    '/guild-automation',
    '/levels',
    '/music',
    '/lyrics',
    '/twitch',
    '/lastfm',
    '/spotify',
]

/**
 * Validate the map for completeness. Throws on any drift so the build (and a unit
 * test) fail loudly rather than shipping a route with missing/duplicate metadata.
 */
export function assertRouteMetaValid(
    routes: RouteMeta[] = PUBLIC_ROUTES,
): void {
    const seen = new Set<string>()
    for (const r of routes) {
        if (!r.path.startsWith('/')) {
            throw new Error(
                `routeMeta: path must start with "/" (got "${r.path}")`,
            )
        }
        if (!r.title.trim()) {
            throw new Error(`routeMeta: empty title for "${r.path}"`)
        }
        if (!r.description.trim()) {
            throw new Error(`routeMeta: empty description for "${r.path}"`)
        }
        if (seen.has(r.path)) {
            throw new Error(`routeMeta: duplicate path "${r.path}"`)
        }
        seen.add(r.path)
    }
}
