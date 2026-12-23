/**
 * Pure HTML/string transforms for the build-time SEO prerender step
 * (`scripts/prerender-seo.ts`). Extracted here so they can be unit-tested without
 * Node `fs` or the resvg native binary — this module has NO side effects and is
 * safe to import in vitest.
 */
import { SITE_ORIGIN, DISALLOWED_PATHS, type RouteMeta } from './routeMeta'

export const OG_IMAGE_PATH = '/og-image.png'
export const OG_IMAGE_URL = SITE_ORIGIN + OG_IMAGE_PATH

export function escAttr(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
}

export function escText(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const META_TAG = /<meta\b[^>]*>/gi

function metaHasAttr(tag: string, attr: string, key: string): boolean {
    const normalized = tag.toLowerCase().replace(/\s+/g, ' ')
    const pair = `${attr}=`.toLowerCase()
    const value = key.toLowerCase()
    return (
        normalized.includes(` ${pair}"${value}"`) ||
        normalized.includes(` ${pair}'${value}'`)
    )
}

/**
 * Replace (or insert before `</head>`) a `<meta {attr}="{key}" content="…">` tag,
 * tolerant of attribute order in the built HTML.
 *
 * Matching uses a fixed `<meta ...>` pattern and a plain attribute lookup, so no
 * regex is ever built from `attr`/`key`. Only `content` is escaped.
 */
export function setMeta(
    html: string,
    attr: 'name' | 'property',
    key: string,
    content: string,
): string {
    const tag = `<meta ${attr}="${key}" content="${escAttr(content)}" />`
    const existing = html
        .match(META_TAG)
        ?.find((t) => metaHasAttr(t, attr, key))
    // Function replacers: `tag`/content may contain `$` and `replace`'s string form
    // would treat `$&`, `$$`, `$n` as patterns. A function replacer emits it literally.
    if (existing) return html.replace(existing, () => tag)
    return html.replace('</head>', () => `    ${tag}\n  </head>`)
}

export function setCanonical(html: string, url: string): string {
    const tag = `<link rel="canonical" href="${escAttr(url)}" />`
    if (/<link[^>]*rel=["']canonical["'][^>]*>/i.test(html)) {
        return html.replace(/<link[^>]*rel=["']canonical["'][^>]*>/i, () => tag)
    }
    return html.replace('</head>', () => `    ${tag}\n  </head>`)
}

function setLanguage(html: string, r: RouteMeta): string {
    let out = html
    if (r.lang) {
        const lang = escAttr(r.lang)
        out = out.replace(/<html\b[^>]*>/i, () => `<html lang="${lang}">`)
    }
    if (!r.alternates) return out
    const links = r.alternates
        .map(
            (a) =>
                `    <link rel="alternate" hreflang="${escAttr(a.hreflang)}" href="${escAttr(SITE_ORIGIN + a.path)}" />\n`,
        )
        .join('')
    return out.replace('</head>', () => `${links}  </head>`)
}

/**
 * The text a crawler without JavaScript reads. Every page used to carry the
 * landing's, so they all looked the same; each now says what it is about.
 */
function setNoscript(html: string, r: RouteMeta): string {
    if (r.path === '/') return html
    return html.replace(
        /(<noscript>\s*)<h1>[^<]*<\/h1>(\s*)<p>[^<]*<\/p>/i,
        (_match, open: string, gap: string) =>
            `${open}<h1>${escText(r.title)}</h1>${gap}<p>${escText(r.description)}</p>`,
    )
}

/**
 * Produce a route's served HTML by swapping the `<head>` of the built template.
 *
 * For alias routes (e.g. `/terms`), `og:url` intentionally reflects the REQUESTED
 * path while `<link rel="canonical">` points at the primary (`/terms-of-service`):
 * social shares of either URL preview correctly, while search engines dedupe to the
 * canonical. The body keeps the SPA `<div id="root">` shell; only its `<noscript>` text changes.
 */
export function renderRouteHtml(template: string, r: RouteMeta): string {
    const pageUrl = SITE_ORIGIN + r.path
    const canonicalUrl = SITE_ORIGIN + (r.canonical ?? r.path)
    let html = template
    html = html.replace(
        /<title>[\s\S]*?<\/title>/i,
        () => `<title>${escText(r.title)}</title>`,
    )
    html = setMeta(html, 'name', 'description', r.description)
    html = setMeta(html, 'property', 'og:title', r.title)
    html = setMeta(html, 'property', 'og:description', r.description)
    html = setMeta(html, 'property', 'og:url', pageUrl)
    html = setMeta(html, 'property', 'og:image', OG_IMAGE_URL)
    html = setMeta(html, 'name', 'twitter:title', r.title)
    html = setMeta(html, 'name', 'twitter:description', r.description)
    html = setMeta(html, 'name', 'twitter:image', OG_IMAGE_URL)
    html = setCanonical(html, canonicalUrl)
    html = setLanguage(html, r)
    return setNoscript(html, r)
}

export function buildSitemap(routes: RouteMeta[]): string {
    const urls = routes
        .filter((r) => r.sitemap !== false)
        .map(
            (r) =>
                `  <url><loc>${escText(SITE_ORIGIN + r.path)}</loc><changefreq>weekly</changefreq></url>`,
        )
        .join('\n')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

export function buildRobots(): string {
    const disallows = DISALLOWED_PATHS.map((p) => `Disallow: ${p}`).join('\n')
    return `User-agent: *\nAllow: /\n${disallows}\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`
}
