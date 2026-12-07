import { type ReactNode } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ADMIN_PERIODS } from '@lucky/shared/constants'
import Button from '@/components/ui/Button'
import Skeleton from '@/components/ui/Skeleton'
import { useAdminFilters } from '@/hooks/useAdminFilters'
import { cn } from '@/lib/utils'
import InfoHint from './InfoHint'
import { useAdminFormat } from './useAdminFormat'
import type { AdminMetricKey } from './adminGlossary'

/** Title and one-line description of an admin page (its h2). */
export function AdminPageHeader({
    id,
    title,
    subtitle,
    actions,
}: Readonly<{
    id: string
    title: string
    subtitle: string
    actions?: ReactNode
}>) {
    return (
        <div className='flex flex-wrap items-end justify-between gap-3'>
            <div className='min-w-0 space-y-1'>
                <h2 id={id} className='type-h2 text-lucky-text-primary'>
                    {title}
                </h2>
                <p className='type-body-sm text-lucky-text-tertiary'>
                    {subtitle}
                </p>
            </div>
            {actions}
        </div>
    )
}

/**
 * Period and scope selectors, last update time and a refresh button, in one
 * compact row. The choice lives in the URL (useAdminFilters), so it follows
 * the reader between admin pages.
 */
export function AdminToolbar({
    updatedAt,
    onRefresh,
    refreshing,
    filters = true,
}: Readonly<{
    updatedAt?: string | number | null
    onRefresh?: () => void
    refreshing?: boolean
    /** Off for pages that are always "now" (system, live). */
    filters?: boolean
}>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const { period, scope, setPeriod, setScope } = useAdminFilters()

    return (
        <div
            role='toolbar'
            aria-label={
                filters
                    ? t('admin.toolbar.label')
                    : t('admin.toolbar.updateLabel')
            }
            // One row that sticks to the top of the scrolling content (from lg
            // up, where <main> scrolls), edge to edge of the content area.
            className='sticky top-0 z-20 -mx-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-lucky-border bg-lucky-bg-primary/95 px-4 py-1.5 backdrop-blur-sm md:-mx-6 md:px-6 lg:flex-nowrap'
        >
            {filters && (
                <>
                    <div className='flex items-center gap-1.5'>
                        <fieldset className='flex items-center gap-1.5'>
                            {/* Floated, the legend sits in the row like a label. */}
                            <legend className='float-left type-meta text-lucky-text-tertiary'>
                                {t('admin.glossary.metrics.period.label')}
                            </legend>
                            <div className='inline-flex rounded-md border border-lucky-border bg-lucky-bg-tertiary p-0.5'>
                                {ADMIN_PERIODS.map((p) => (
                                    <button
                                        key={p}
                                        type='button'
                                        aria-pressed={period === p}
                                        onClick={() => setPeriod(p)}
                                        className={cn(
                                            'lucky-focus-visible rounded-[5px] px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors',
                                            period === p
                                                ? 'bg-lucky-brand-strong text-white'
                                                : 'text-lucky-text-secondary hover:text-lucky-text-primary',
                                        )}
                                    >
                                        {t(`admin.toolbar.periods.${p}`)}
                                    </button>
                                ))}
                            </div>
                        </fieldset>
                        <InfoHint metric='period' />
                    </div>
                    <div className='flex items-center gap-1.5'>
                        <button
                            type='button'
                            role='switch'
                            aria-checked={scope === 'external'}
                            onClick={() =>
                                setScope(
                                    scope === 'external' ? 'all' : 'external',
                                )
                            }
                            className='lucky-focus-visible group inline-flex items-center gap-2 rounded-md px-1 py-1 text-xs font-semibold text-lucky-text-secondary hover:text-lucky-text-primary'
                        >
                            <span
                                aria-hidden='true'
                                className={cn(
                                    'relative inline-block h-4 w-7 rounded-full border transition-colors',
                                    scope === 'external'
                                        ? 'border-lucky-brand bg-lucky-brand-strong'
                                        : 'border-lucky-border-strong bg-lucky-bg-tertiary',
                                )}
                            >
                                <span
                                    className={cn(
                                        'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-lucky-text-primary transition-[left]',
                                        scope === 'external'
                                            ? 'left-3.5'
                                            : 'left-0.5',
                                    )}
                                />
                            </span>
                            {t('admin.toolbar.externalOnly')}
                        </button>
                        <InfoHint metric='scope' />
                    </div>
                </>
            )}
            <div className='ml-auto flex items-center gap-2'>
                {updatedAt ? (
                    <span className='type-meta tabular-nums text-lucky-text-tertiary'>
                        {t('admin.toolbar.updatedAt', {
                            time: f.clock(updatedAt),
                        })}
                    </span>
                ) : null}
                {onRefresh && (
                    <Button
                        variant='ghost'
                        size='sm'
                        onClick={onRefresh}
                        aria-label={t('admin.toolbar.refresh')}
                        title={t('admin.toolbar.refresh')}
                        className='h-8 w-8 px-0'
                    >
                        <RefreshCw
                            className={cn(
                                'h-4 w-4',
                                refreshing && 'animate-spin',
                            )}
                            aria-hidden='true'
                        />
                    </Button>
                )}
            </div>
        </div>
    )
}

/** A titled block of an admin page, with an optional info hint. */
export function AdminPanel({
    title,
    metric,
    actions,
    children,
    className,
    headingLevel = 'h3',
}: Readonly<{
    title: string
    metric?: AdminMetricKey
    actions?: ReactNode
    children: ReactNode
    className?: string
    headingLevel?: 'h2' | 'h3'
}>) {
    const Heading = headingLevel
    return (
        <section className={cn('surface-panel min-w-0 p-4', className)}>
            <div className='mb-3 flex items-center justify-between gap-2'>
                <div className='flex min-w-0 items-center gap-1'>
                    <Heading className='truncate text-sm font-semibold text-lucky-text-primary'>
                        {title}
                    </Heading>
                    {metric && <InfoHint metric={metric} />}
                </div>
                {actions}
            </div>
            {children}
        </section>
    )
}

/** Loading skeleton shaped like a page of tiles and panels. */
export function AdminLoading({ rows = 3 }: Readonly<{ rows?: number }>) {
    const { t } = useTranslation()
    return (
        <div className='space-y-3' aria-busy='true'>
            <span className='sr-only'>{t('common.loading')}</span>
            <div className='grid grid-cols-2 gap-3 lg:grid-cols-4'>
                {Array.from({ length: 4 }, (_, i) => (
                    <Skeleton key={i} className='h-24 w-full' />
                ))}
            </div>
            {Array.from({ length: rows }, (_, i) => (
                <Skeleton key={i} className='h-40 w-full' />
            ))}
        </div>
    )
}

/** Error state with a retry button. */
export function AdminError({ onRetry }: Readonly<{ onRetry: () => void }>) {
    const { t } = useTranslation()
    return (
        <div
            role='alert'
            className='flex flex-wrap items-center gap-3 rounded-lg border border-lucky-error/30 bg-lucky-error/10 px-4 py-3'
        >
            <AlertCircle
                className='h-4 w-4 shrink-0 text-lucky-error-text'
                aria-hidden='true'
            />
            <p className='type-body-sm flex-1 text-lucky-error-text'>
                {t('admin.state.loadFailed')}
            </p>
            <Button variant='secondary' size='sm' onClick={onRetry}>
                {t('admin.state.retry')}
            </Button>
        </div>
    )
}

/** A short "nothing here" line inside a panel. */
export function AdminEmpty({ children }: Readonly<{ children: ReactNode }>) {
    return (
        <p className='type-body-sm py-6 text-center text-lucky-text-tertiary'>
            {children}
        </p>
    )
}

/**
 * Loading skeleton, error with retry, or the page body once the query has
 * data: the same three states on every admin page.
 */
export function AdminQueryState<T>({
    query,
    rows,
    children,
}: Readonly<{
    query: {
        isLoading: boolean
        isError: boolean
        data?: T
        refetch: () => unknown
    }
    /** Skeleton size while loading. */
    rows?: number
    children: (data: T) => ReactNode
}>) {
    if (query.isLoading) return <AdminLoading rows={rows} />
    if (query.isError || !query.data)
        return <AdminError onRetry={() => void query.refetch()} />
    return <>{children(query.data)}</>
}
