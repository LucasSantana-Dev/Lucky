import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ShelfProps {
    id: string
    /** Small caps line above the title ("Parecido com", "No servidor"). */
    strapline?: string
    /** Round picture before the title, for shelves anchored on an artist. */
    anchor?: ReactNode
    title: string
    /** Buttons on the right of the title ("Ver todos"). */
    actions?: ReactNode
    children: ReactNode
    /** Shown in place of the row while it has nothing to show. */
    placeholder?: ReactNode
}

/**
 * A titled row that scrolls sideways, with previous/next buttons on wide
 * screens and touch scroll everywhere else.
 */
export default function Shelf({
    id,
    strapline,
    anchor,
    title,
    actions,
    children,
    placeholder,
}: ShelfProps) {
    const { t } = useTranslation('preferredArtists')
    const rowRef = useRef<HTMLDivElement>(null)
    const [canPrev, setCanPrev] = useState(false)
    const [canNext, setCanNext] = useState(false)

    const update = useCallback(() => {
        const row = rowRef.current
        if (!row) return
        setCanPrev(row.scrollLeft > 4)
        setCanNext(row.scrollLeft + row.clientWidth < row.scrollWidth - 4)
    }, [])

    useEffect(() => {
        update()
        const row = rowRef.current
        if (!row || typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(update)
        observer.observe(row)
        return () => observer.disconnect()
    }, [update, children])

    const page = (direction: 1 | -1) => {
        const row = rowRef.current
        if (!row) return
        row.scrollBy({
            left: direction * row.clientWidth * 0.85,
            behavior: 'smooth',
        })
    }

    const headingId = `shelf-${id}`

    return (
        <section aria-labelledby={headingId} className='space-y-4'>
            <div className='flex items-end justify-between gap-4'>
                <div className='flex min-w-0 items-center gap-3'>
                    {anchor}
                    <div className='min-w-0'>
                        {strapline && (
                            <p className='type-meta uppercase tracking-[0.14em] text-lucky-text-tertiary'>
                                {strapline}
                            </p>
                        )}
                        <h2
                            id={headingId}
                            className='truncate type-h2 text-lucky-text-primary'
                        >
                            {title}
                        </h2>
                    </div>
                </div>
                <div className='flex shrink-0 items-center gap-2'>
                    {actions}
                    <div className='hidden gap-1 md:flex'>
                        <button
                            type='button'
                            onClick={() => page(-1)}
                            disabled={!canPrev}
                            aria-label={t('shelfPrevious')}
                            aria-controls={`${headingId}-row`}
                            className='lucky-focus-visible rounded-full p-1.5 ring-1 ring-lucky-border text-lucky-text-secondary hover:bg-lucky-bg-tertiary disabled:opacity-30'
                        >
                            <ChevronLeft className='h-4 w-4' />
                        </button>
                        <button
                            type='button'
                            onClick={() => page(1)}
                            disabled={!canNext}
                            aria-label={t('shelfNext')}
                            aria-controls={`${headingId}-row`}
                            className='lucky-focus-visible rounded-full p-1.5 ring-1 ring-lucky-border text-lucky-text-secondary hover:bg-lucky-bg-tertiary disabled:opacity-30'
                        >
                            <ChevronRight className='h-4 w-4' />
                        </button>
                    </div>
                </div>
            </div>
            {placeholder ?? (
                <div
                    id={`${headingId}-row`}
                    ref={rowRef}
                    onScroll={update}
                    className={cn(
                        '-mx-1 flex snap-x gap-5 overflow-x-auto px-1 pb-2',
                        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
                    )}
                >
                    {children}
                </div>
            )}
        </section>
    )
}

/** Grey round placeholders while a shelf loads. */
export function ShelfSkeleton({ count = 6 }: { count?: number }) {
    return (
        <div className='flex gap-5 overflow-hidden' aria-hidden='true'>
            {Array.from({ length: count }, (_, i) => (
                <div key={i} className='w-28 shrink-0 sm:w-32'>
                    <div className='aspect-square w-full animate-pulse rounded-full bg-lucky-bg-tertiary' />
                    <div className='mx-auto mt-3 h-3 w-3/4 animate-pulse rounded bg-lucky-bg-tertiary' />
                </div>
            ))}
        </div>
    )
}
