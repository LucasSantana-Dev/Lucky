import type { ReactNode } from 'react'

interface ShelfProps {
    id: string
    /** Small caps line above the title ("No servidor"). */
    strapline?: string
    /** Round picture before the title, for sections anchored on an artist. */
    anchor?: ReactNode
    title: string
    /** Buttons on the right of the title ("Ver todos"). */
    actions?: ReactNode
    children: ReactNode
    /** Shown in place of the grid while it has nothing to show. */
    placeholder?: ReactNode
}

/**
 * A titled section of artist cards in a wrapping grid: more cards add rows
 * below, so nothing hides behind sideways arrows.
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
    const headingId = `shelf-${id}`

    return (
        <section aria-labelledby={headingId} className='space-y-4'>
            <div className='flex flex-wrap items-end justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-3'>
                    {anchor}
                    <div className='min-w-0'>
                        {strapline && (
                            <p className='mb-1 type-meta uppercase tracking-[0.14em] text-lucky-text-tertiary'>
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
                {actions && (
                    <div className='flex shrink-0 items-center gap-2'>
                        {actions}
                    </div>
                )}
            </div>
            {placeholder ?? (
                <div className='grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]'>
                    {children}
                </div>
            )}
        </section>
    )
}

/** Grey round placeholders while a shelf loads. */
export function ShelfSkeleton({ count = 6 }: { count?: number }) {
    return (
        <div
            className='grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-4 gap-y-7 overflow-hidden sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]'
            aria-hidden='true'
        >
            {Array.from({ length: count }, (_, i) => (
                <div key={i}>
                    <div className='aspect-square w-full animate-pulse rounded-full bg-lucky-bg-tertiary' />
                    <div className='mx-auto mt-3 h-3 w-3/4 animate-pulse rounded bg-lucky-bg-tertiary' />
                </div>
            ))}
        </div>
    )
}
