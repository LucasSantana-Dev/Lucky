/**
 * Build-time per-route SEO generation (runs AFTER `vite build`, on `dist/`).
 *
 * For each public route it writes a `dist/<route>/index.html` copy of the built
 * `index.html` with the `<head>` swapped (via the pure transforms in
 * `src/lib/seo/prerender.ts`) — so non-JS crawlers see real per-route metadata.
 * The page body is left as the unrendered SPA shell (`<div id="root">`), so the
 * client still `createRoot`-mounts normally (no hydration step, no mismatch).
 *
 * Also emits `sitemap.xml`, `robots.txt`, and a real 1200×630 `og-image.png`.
 * Closes issues #1131 + #1132. See ADR 2026-06-01-public-route-seo-rendering.
 */
import {
    readFileSync,
    writeFileSync,
    mkdirSync,
    copyFileSync,
    existsSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_ROUTES, assertRouteMetaValid } from '../src/lib/seo/routeMeta'
import {
    renderRouteHtml,
    buildSitemap,
    buildRobots,
} from '../src/lib/seo/prerender'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const distDir = resolve(scriptDir, '../dist')
const publicDir = resolve(scriptDir, '../public')

function writeRouteFile(html: string, routePath: string): string {
    // '/' -> dist/index.html ; '/docs' -> dist/docs/index.html
    const rel =
        routePath === '/'
            ? 'index.html'
            : join(routePath.slice(1), 'index.html')
    const out = join(distDir, rel)
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, html, 'utf8')
    return rel
}

/** Emit the 1200×630 og-image by copying the designed asset `public/og-image.png`
 *  (rendered by `branding/source/banners.py`). Fail-soft: if the asset is missing or
 *  cannot be copied, fall back to copying the existing logo so /og-image.png always
 *  resolves to a real image (build never breaks on the image). */
async function generateOgImage(): Promise<string> {
    const out = join(distDir, 'og-image.png')
    const designedPath = join(publicDir, 'og-image.png')
    const logoPath = join(publicDir, 'lucky-logo.png')
    try {
        copyFileSync(designedPath, out)
        return 'designed asset (public/og-image.png)'
    } catch (err) {
        const reason = err instanceof Error ? err.message : String(err)
        if (existsSync(logoPath)) {
            copyFileSync(logoPath, out)
            return `fallback to lucky-logo.png (designed asset unavailable: ${reason})`
        }
        return `SKIPPED: no og-image written (${reason}, no logo fallback)`
    }
}

async function main(): Promise<void> {
    // Fail loudly before writing anything if the metadata map is incomplete.
    assertRouteMetaValid()

    const templatePath = join(distDir, 'index.html')
    if (!existsSync(templatePath)) {
        throw new Error(
            `prerender-seo: ${templatePath} not found — run \`vite build\` first.`,
        )
    }
    const template = readFileSync(templatePath, 'utf8')

    // A throw mid-loop leaves dist/ partially written; that's acceptable because a
    // non-zero exit fails the build and CI/CD rejects the incomplete artifact.
    const written: string[] = []
    for (const route of PUBLIC_ROUTES) {
        written.push(
            writeRouteFile(renderRouteHtml(template, route), route.path),
        )
    }

    writeFileSync(
        join(distDir, 'sitemap.xml'),
        buildSitemap(PUBLIC_ROUTES),
        'utf8',
    )
    writeFileSync(join(distDir, 'robots.txt'), buildRobots(), 'utf8')
    const ogStatus = await generateOgImage()

    console.log('[prerender-seo] per-route HTML written:')
    for (const rel of written) console.log(`  - dist/${rel}`)
    console.log('[prerender-seo] dist/sitemap.xml, dist/robots.txt written')
    console.log(`[prerender-seo] og-image: ${ogStatus}`)
}

main().catch((err) => {
    console.error('[prerender-seo] FAILED:', err)
    process.exit(1)
})
