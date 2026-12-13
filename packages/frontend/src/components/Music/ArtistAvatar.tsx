import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { avatarFallback } from '@/lib/artistAvatar'

const SIZES = {
    xs: 'h-8 w-8 text-[11px]',
    sm: 'h-10 w-10 text-xs',
    /** Fills its parent's width as a square (artist circles). */
    fill: 'aspect-square w-full text-2xl',
} as const

interface ArtistAvatarProps {
    name: string
    /** https photo, or null/undefined to show initials. */
    imageUrl?: string | null
    size?: keyof typeof SIZES
    className?: string
}

/**
 * Round artist photo for ranking rows. Shows the initials on a tint per name
 * while the photo loads, when there is none and when it fails, so a row
 * never shows a broken image. Decorative: the row's text names the artist.
 */
export default function ArtistAvatar({
    name,
    imageUrl,
    size = 'xs',
    className,
}: ArtistAvatarProps) {
    const [broken, setBroken] = useState(false)
    const [loaded, setLoaded] = useState(false)
    useEffect(() => {
        setBroken(false)
        setLoaded(false)
    }, [imageUrl])

    const fallback = avatarFallback(name)
    const showImage = Boolean(imageUrl) && !broken

    return (
        <span
            aria-hidden='true'
            className={cn(
                'relative inline-flex shrink-0 overflow-hidden rounded-full',
                SIZES[size],
                className,
            )}
        >
            {(!showImage || !loaded) && (
                <span
                    data-testid='artist-avatar-fallback'
                    className='absolute inset-0 flex items-center justify-center font-semibold tracking-wide'
                    style={{
                        backgroundColor: `hsl(${fallback.hue} 28% 24%)`,
                        color: `hsl(${fallback.hue} 45% 82%)`,
                    }}
                >
                    {fallback.initials}
                </span>
            )}
            {showImage && (
                <img
                    src={imageUrl ?? undefined}
                    alt=''
                    loading='lazy'
                    decoding='async'
                    referrerPolicy='no-referrer'
                    onLoad={() => setLoaded(true)}
                    onError={() => setBroken(true)}
                    className={cn(
                        'relative h-full w-full object-cover transition-opacity duration-200',
                        loaded ? 'opacity-100' : 'opacity-0',
                    )}
                />
            )}
        </span>
    )
}
