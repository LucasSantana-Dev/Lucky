import pt from '@/locales/pt-BR.json'
import es from '@/locales/es.json'
import { describe, expect, it } from 'vitest'
import { PAGES } from '@/data/docsContent'
import {
    PUBLIC_ROUTES,
    ROUTE_META_BY_PATH,
    DISALLOWED_PATHS,
    SITE_ORIGIN,
    DOCS_PAGES_META,
    assertRouteMetaValid,
    docsCanonicalUrl,
    docsMetaFor,
    metaFor,
    type RouteMeta,
} from './routeMeta'

describe('routeMeta', () => {
    it('is internally valid (non-empty, unique paths)', () => {
        expect(() => assertRouteMetaValid()).not.toThrow()
    })

    it('covers exactly the verified public routes', () => {
        const paths = PUBLIC_ROUTES.map((r) => r.path)
            .filter((p) => !p.startsWith('/docs/'))
            .sort()
        expect(paths).toEqual(
            [
                '/',
                '/changelog',
                '/docs',
                '/es',
                '/pt',
                '/privacy',
                '/privacy-policy',
                '/stats',
                '/support',
                '/terms',
                '/terms-of-service',
            ].sort(),
        )
    })

    it('does NOT prerender the auth-gated /features route', () => {
        expect(ROUTE_META_BY_PATH['/features']).toBeUndefined()
    })

    it('points alias routes at their canonical and excludes them from the sitemap', () => {
        expect(ROUTE_META_BY_PATH['/terms']?.canonical).toBe(
            '/terms-of-service',
        )
        expect(ROUTE_META_BY_PATH['/terms']?.sitemap).toBe(false)
        expect(ROUTE_META_BY_PATH['/privacy']?.canonical).toBe(
            '/privacy-policy',
        )
        expect(ROUTE_META_BY_PATH['/privacy']?.sitemap).toBe(false)
    })

    it('lists only canonical (non-alias) routes in the sitemap set', () => {
        const inSitemap = PUBLIC_ROUTES.filter(
            (r) => r.sitemap !== false && !r.path.startsWith('/docs/'),
        ).map((r) => r.path)
        expect(inSitemap.sort()).toEqual(
            [
                '/',
                '/changelog',
                '/docs',
                '/es',
                '/pt',
                '/privacy-policy',
                '/stats',
                '/support',
                '/terms-of-service',
            ].sort(),
        )
    })

    it('never disallows a public canonical path in robots', () => {
        const canonicals = PUBLIC_ROUTES.filter((r) => r.sitemap !== false).map(
            (r) => r.canonical ?? r.path,
        )
        for (const c of canonicals) {
            expect(DISALLOWED_PATHS).not.toContain(c)
        }
    })

    it('exposes the production origin', () => {
        expect(SITE_ORIGIN).toBe('https://lucky.lucassantana.tech')
    })

    it('rejects an empty title', () => {
        const bad: RouteMeta[] = [{ path: '/x', title: '  ', description: 'd' }]
        expect(() => assertRouteMetaValid(bad)).toThrow(/empty title/)
    })

    it('rejects a duplicate path', () => {
        const bad: RouteMeta[] = [
            { path: '/x', title: 't', description: 'd' },
            { path: '/x', title: 't2', description: 'd2' },
        ]
        expect(() => assertRouteMetaValid(bad)).toThrow(/duplicate path/)
    })

    it('metaFor returns title+description for a known route', () => {
        expect(metaFor('/changelog')).toEqual({
            title: 'Changelog · Lucky',
            description: 'Release notes and version history for Lucky.',
        })
    })

    it('metaFor throws on an unregistered path', () => {
        expect(() => metaFor('/nope')).toThrow(/no metadata registered/)
    })

    it('has one docs entry per docs page, same slug and title', () => {
        expect(DOCS_PAGES_META.map((d) => [d.slug, d.title])).toEqual(
            PAGES.map((p) => [p.slug, p.title]),
        )
    })

    it('prerenders every docs page at /docs/<slug> and lists it in the sitemap', () => {
        for (const p of PAGES) {
            const route = ROUTE_META_BY_PATH[`/docs/${p.slug}`]
            expect(route?.title).toBe(`${p.title} — Lucky docs`)
            if (p.slug === 'overview') {
                expect(route?.canonical).toBe('/docs')
                expect(route?.sitemap).toBe(false)
            } else {
                expect(route?.sitemap).not.toBe(false)
            }
        }
    })

    it('canonicalizes docs pages to their path URL', () => {
        expect(docsCanonicalUrl('music')).toBe(`${SITE_ORIGIN}/docs/music`)
        expect(docsCanonicalUrl('overview')).toBe(`${SITE_ORIGIN}/docs`)
        expect(docsMetaFor('nope').title).toBe('Documentation — Lucky')
    })

    it.each([
        ['/pt', pt.landing.meta],
        ['/es', es.landing.meta],
    ])('%s has the title and description of its locale file', (path, meta) => {
        expect(metaFor(path)).toEqual(meta)
    })
})
