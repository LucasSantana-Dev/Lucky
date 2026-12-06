import { useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { usePageMetadata } from '@/hooks/usePageMetadata'
import DocsShell from '@/components/DocsShell/DocsShell'
import { NAV, PAGES, type DocsPage } from '@/data/docsContent'
import { docsCanonicalUrl, docsMetaFor } from '@/lib/seo/routeMeta'

function pageFromSlug(slug: string | null): DocsPage {
    return PAGES.find((p) => p.slug === slug) ?? PAGES[0]!
}

export default function Docs() {
    const { slug } = useParams()
    const [searchParams] = useSearchParams()
    // /docs/<slug> is the indexable URL; ?page=<slug> is the old form, kept so
    // links already shared keep working (its canonical points at the path).
    const page = useMemo(
        () => pageFromSlug(slug ?? searchParams.get('page')),
        [slug, searchParams],
    )
    const meta = docsMetaFor(page.slug)

    usePageMetadata({
        title: meta.title,
        description: meta.description,
        canonical: docsCanonicalUrl(page.slug),
    })

    const Content = page.content

    return (
        <DocsShell
            nav={NAV}
            breadcrumb={page.breadcrumb}
            title={page.title}
            toc={page.toc}
        >
            <Content />
        </DocsShell>
    )
}
