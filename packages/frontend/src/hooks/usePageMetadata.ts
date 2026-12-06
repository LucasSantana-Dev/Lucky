import { useEffect } from 'react'

interface PageMetadataOptions {
    title: string
    description?: string
    /** Absolute canonical URL; replaces the one the served HTML shipped with. */
    canonical?: string
}

export function usePageMetadata({
    title,
    description,
    canonical,
}: PageMetadataOptions) {
    useEffect(() => {
        document.title = title

        if (description) {
            let metaDescription = document.querySelector(
                'meta[name="description"]',
            )
            if (!metaDescription) {
                metaDescription = document.createElement('meta')
                metaDescription.setAttribute('name', 'description')
                document.head.appendChild(metaDescription)
            }
            metaDescription.setAttribute('content', description)
        }

        if (canonical) {
            let link = document.querySelector('link[rel="canonical"]')
            if (!link) {
                link = document.createElement('link')
                link.setAttribute('rel', 'canonical')
                document.head.appendChild(link)
            }
            link.setAttribute('href', canonical)
        }
    }, [title, description, canonical])
}
