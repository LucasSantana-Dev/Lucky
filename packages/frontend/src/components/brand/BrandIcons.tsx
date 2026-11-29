import type { SVGProps } from 'react'
import { BRAND_HEX, BRAND_PATH, type BrandName } from './brands'

export interface BrandIconProps extends Omit<SVGProps<SVGSVGElement>, 'fill'> {
    brand: BrandName
    /** 'brand' paints the official color; 'current' follows the text color. */
    tone?: 'brand' | 'current'
    title?: string
}

export function BrandIcon({
    brand,
    tone = 'brand',
    title,
    ...props
}: BrandIconProps) {
    const labelled = Boolean(title)
    return (
        <svg
            viewBox='0 0 24 24'
            xmlns='http://www.w3.org/2000/svg'
            fill={tone === 'brand' ? BRAND_HEX[brand] : 'currentColor'}
            role={labelled ? 'img' : undefined}
            aria-hidden={labelled ? undefined : true}
            focusable='false'
            data-brand={brand}
            {...props}
        >
            {labelled && <title>{title}</title>}
            <path d={BRAND_PATH[brand]} />
        </svg>
    )
}

/** Drop-in replacements for lucide icons (e.g. in navConfig). */
export function SpotifyIcon({ className }: { className?: string }) {
    return <BrandIcon brand='spotify' className={className} />
}

export function LastFmIcon({ className }: { className?: string }) {
    return <BrandIcon brand='lastfm' className={className} />
}

export function TwitchIcon({ className }: { className?: string }) {
    return <BrandIcon brand='twitch' className={className} />
}

export function DiscordIcon({ className }: { className?: string }) {
    return <BrandIcon brand='discord' className={className} />
}
