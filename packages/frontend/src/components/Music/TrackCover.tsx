import { useEffect, useMemo, useState } from 'react'
import { Music2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { trackCoverCandidates } from '@/lib/trackCover'

const SIZES = {
    xs: 'h-8 w-8 rounded',
    sm: 'h-10 w-10 rounded',
    md: 'h-12 w-12 rounded-md',
    lg: 'h-16 w-16 rounded-lg sm:h-20 sm:w-20',
    /** Fills its parent, which sets the size and the corners. */
    fill: 'h-full w-full',
} as const

const ICON_SIZES = {
    xs: 'h-3.5 w-3.5',
    sm: 'h-4 w-4',
    md: 'h-5 w-5',
    lg: 'h-7 w-7',
    fill: 'h-12 w-12',
} as const

interface TrackCoverProps {
    thumbnail?: string | null
    /** Track link; a YouTube link gives a cover when none was saved. */
    url?: string | null
    size?: keyof typeof SIZES
    className?: string
}

/**
 * Album art or video frame for a track row. Tries the saved art, then the
 * YouTube frame, and ends on a music note tile when every image fails, so a
 * row never shows a broken image. Decorative: the row's text names the track.
 */
export default function TrackCover({
    thumbnail,
    url,
    size = 'sm',
    className,
}: TrackCoverProps) {
    const candidates = useMemo(
        () => trackCoverCandidates(thumbnail, url),
        [thumbnail, url],
    )
    const [attempt, setAttempt] = useState(0)
    useEffect(() => setAttempt(0), [candidates])
    const src = candidates[attempt]

    if (src) {
        return (
            <img
                src={src}
                alt=''
                loading='lazy'
                decoding='async'
                referrerPolicy='no-referrer'
                onError={() => setAttempt((n) => n + 1)}
                className={cn(
                    'shrink-0 bg-lucky-bg-active object-cover',
                    SIZES[size],
                    className,
                )}
            />
        )
    }
    return (
        <span
            data-testid='track-cover-fallback'
            aria-hidden='true'
            className={cn(
                'flex shrink-0 items-center justify-center bg-lucky-brand/15 text-lucky-brand-text',
                SIZES[size],
                className,
            )}
        >
            <Music2 className={ICON_SIZES[size]} />
        </span>
    )
}
