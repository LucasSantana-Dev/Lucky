import { describe, expect, it } from 'vitest'
import {
    renderRouteHtml,
    buildSitemap,
    buildRobots,
    OG_IMAGE_URL,
} from './prerender'
import { PUBLIC_ROUTES, ROUTE_META_BY_PATH, type RouteMeta } from './routeMeta'

const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <title>Default Title</title>
    <meta name="description" content="default description" />
    <meta property="og:title" content="Default Title" />
    <meta property="og:description" content="default description" />
    <meta property="og:url" content="https://lucky.lucassantana.tech" />
    <meta property="og:image" content="https://lucky.lucassantana.tech/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Default Title" />
    <meta name="twitter:description" content="default description" />
    <meta name="twitter:image" content="https://lucky.lucassantana.tech/og-image.png" />
    <link rel="canonical" href="https://lucky.lucassantana.tech/" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/index.js"></script>
  </body>
</html>`

function getCanonical(html: string): string | null {
    return html.match(/<link rel="canonical" href="([^"]*)"/)?.[1] ?? null
}
function getMeta(html: string, attr: string, key: string): string | null {
    for (const m of html.matchAll(/<meta (\w+)="([^"]*)" content="([^"]*)"/g)) {
        if (m[1] === attr && m[2] === key) return m[3] ?? null
    }
    return null
}

describe('renderRouteHtml', () => {
    it('swaps in distinct per-route title/description/og/canonical', () => {
        const html = renderRouteHtml(
            TEMPLATE,
            ROUTE_META_BY_PATH['/changelog']!,
        )
        expect(html).toContain('<title>Changelog · Lucky</title>')
        expect(getMeta(html, 'name', 'description')).toBe(
            'Release notes and version history for Lucky.',
        )
        expect(getMeta(html, 'property', 'og:title')).toBe('Changelog · Lucky')
        expect(getMeta(html, 'property', 'og:url')).toBe(
            'https://lucky.lucassantana.tech/changelog',
        )
        expect(getCanonical(html)).toBe(
            'https://lucky.lucassantana.tech/changelog',
        )
        expect(getMeta(html, 'property', 'og:image')).toBe(OG_IMAGE_URL)
    })

    it('preserves the unrendered SPA body shell and the module script', () => {
        const html = renderRouteHtml(TEMPLATE, ROUTE_META_BY_PATH['/docs']!)
        expect(html).toContain('<div id="root"></div>')
        expect(html).toContain(
            '<script type="module" src="/assets/index.js"></script>',
        )
    })

    it('points an alias og:url at its own path but canonical at the primary', () => {
        const html = renderRouteHtml(TEMPLATE, ROUTE_META_BY_PATH['/terms']!)
        expect(getMeta(html, 'property', 'og:url')).toBe(
            'https://lucky.lucassantana.tech/terms',
        )
        expect(getCanonical(html)).toBe(
            'https://lucky.lucassantana.tech/terms-of-service',
        )
    })

    it('leaves twitter:card (summary_large_image) untouched', () => {
        const html = renderRouteHtml(TEMPLATE, ROUTE_META_BY_PATH['/']!)
        expect(getMeta(html, 'name', 'twitter:card')).toBe(
            'summary_large_image',
        )
    })

    it('escapes HTML-special characters in metadata', () => {
        const route: RouteMeta = {
            path: '/x',
            title: 'A & B <x>',
            description: 'desc "q" & <y>',
        }
        const html = renderRouteHtml(TEMPLATE, route)
        expect(html).toContain('<title>A &amp; B &lt;x&gt;</title>')
        expect(getMeta(html, 'name', 'description')).toBe(
            'desc &quot;q&quot; &amp; &lt;y&gt;',
        )
    })

    it('emits literal $-sequences from metadata (no replacement-pattern corruption)', () => {
        const route: RouteMeta = {
            path: '/x',
            title: 'Pay $1 or $$ now',
            description: 'Save $$ and $1 today',
        }
        const html = renderRouteHtml(TEMPLATE, route)
        // Without function replacers, `$$` collapses to `$` and `$1` is reinterpreted.
        expect(html).toContain('<title>Pay $1 or $$ now</title>')
        expect(getMeta(html, 'name', 'description')).toBe(
            'Save $$ and $1 today',
        )
    })
})

describe('buildSitemap', () => {
    it('lists only canonical (non-alias) public routes', () => {
        const xml = buildSitemap(PUBLIC_ROUTES)
        const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
        const docsPages = locs.filter((l) => l?.includes('/docs/'))
        expect(docsPages).toContain(
            'https://lucky.lucassantana.tech/docs/music',
        )
        expect(docsPages).not.toContain(
            'https://lucky.lucassantana.tech/docs/overview',
        )
        expect(locs.filter((l) => !l?.includes('/docs/')).sort()).toEqual(
            [
                'https://lucky.lucassantana.tech/',
                'https://lucky.lucassantana.tech/docs',
                'https://lucky.lucassantana.tech/pt',
                'https://lucky.lucassantana.tech/es',
                'https://lucky.lucassantana.tech/changelog',
                'https://lucky.lucassantana.tech/terms-of-service',
                'https://lucky.lucassantana.tech/privacy-policy',
                'https://lucky.lucassantana.tech/support',
                'https://lucky.lucassantana.tech/stats',
            ].sort(),
        )
        // aliases excluded
        expect(locs).not.toContain('https://lucky.lucassantana.tech/terms')
        expect(locs).not.toContain('https://lucky.lucassantana.tech/privacy')
    })
})

describe('buildRobots', () => {
    it('allows root, disallows dashboard + api, and links the sitemap', () => {
        const txt = buildRobots()
        expect(txt).toContain('User-agent: *')
        expect(txt).toContain('Allow: /')
        expect(txt).toContain('Disallow: /api/')
        expect(txt).toContain('Disallow: /features')
        expect(txt).toContain(
            'Sitemap: https://lucky.lucassantana.tech/sitemap.xml',
        )
    })
})

describe('localized landing pages', () => {
    const SHELL = TEMPLATE.replace(
        '<div id="root"></div>',
        '<div id="root"></div><noscript>\n<h1>Lucky</h1>\n<p>English text</p>\n<p><a href="/docs">Docs</a></p></noscript>',
    )

    it('serves /pt in Portuguese, linked to the other languages', () => {
        const html = renderRouteHtml(SHELL, ROUTE_META_BY_PATH['/pt']!)
        expect(html).toContain('<html lang="pt-BR">')
        expect(getCanonical(html)).toBe('https://lucky.lucassantana.tech/pt')
        const links = [
            ...html.matchAll(
                /rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g,
            ),
        ].map((m) => [m[1], m[2]])
        expect(links).toEqual([
            ['en', 'https://lucky.lucassantana.tech/'],
            ['pt-BR', 'https://lucky.lucassantana.tech/pt'],
            ['es', 'https://lucky.lucassantana.tech/es'],
            ['x-default', 'https://lucky.lucassantana.tech/'],
        ])
        expect(html).toContain('<h1>Lucky: bot de música grátis')
        expect(html).not.toContain('English text')
        expect(html).toContain('<a href="/docs">Docs</a>')
    })

    it('keeps the English landing text on / and links it back', () => {
        const html = renderRouteHtml(SHELL, ROUTE_META_BY_PATH['/']!)
        expect(html).toContain('<html lang="en">')
        expect(html).toContain('English text')
        expect(html).toContain('hreflang="es"')
    })

    it('adds no language links to pages that exist only in English', () => {
        const html = renderRouteHtml(SHELL, ROUTE_META_BY_PATH['/docs']!)
        expect(html).not.toContain('hreflang')
        expect(html).toContain('<h1>Documentation')
    })
})
