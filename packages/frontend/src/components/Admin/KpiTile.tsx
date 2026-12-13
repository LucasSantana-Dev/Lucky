import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AdminMetric } from '@lucky/shared/constants'
import { computeDelta, type Delta } from '@/lib/adminFormat'
import { cn } from '@/lib/utils'
import { useAdminFormat } from './useAdminFormat'
import InfoHint from './InfoHint'
import type { AdminMetricKey } from './adminGlossary'

const TONE_CLASS: Record<Delta['tone'], string> = {
    good: 'text-lucky-success',
    bad: 'text-lucky-error-text',
    neutral: 'text-lucky-text-tertiary',
}

const DELTA_ICON: Record<Delta['direction'], typeof Minus> = {
    up: ArrowUpRight,
    new: ArrowUpRight,
    down: ArrowDownRight,
    flat: Minus,
}

/** Change against the previous window, with icon and words, not just color. */
export function DeltaBadge({ delta }: Readonly<{ delta: Delta }>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const Icon = DELTA_ICON[delta.direction]
    let text = f.deltaPct(delta.pct ?? 0)
    if (delta.direction === 'new') text = t('admin.delta.new')
    else if (delta.direction === 'flat') text = t('admin.delta.flat')
    const toneWord =
        delta.tone === 'neutral' ? null : t(`admin.delta.${delta.tone}`)
    return (
        <span
            className={cn(
                'inline-flex items-center gap-1 rounded-full bg-lucky-bg-primary/60 px-2 py-0.5 text-xs font-bold tabular-nums',
                TONE_CLASS[delta.tone],
            )}
            data-tone={delta.tone}
        >
            <Icon className='h-3.5 w-3.5' aria-hidden='true' />
            <span>{text}</span>
            <span className='sr-only'>
                {' '}
                {t('admin.delta.vsPrevious')}
                {toneWord ? `, ${toneWord}` : ''}
            </span>
        </span>
    )
}

/**
 * One number of the overview: plain label, value, change against the
 * previous window (colored by whether that change is good), a short visible
 * explanation and an info button with the full definition.
 */
export default function KpiTile({
    metric,
    value,
    display,
    comparison,
    polarity = 'up',
}: Readonly<{
    metric: AdminMetricKey
    value: number
    display: string
    comparison?: AdminMetric
    polarity?: 'up' | 'down' | 'none'
}>) {
    const { t } = useTranslation()
    const delta =
        comparison && comparison.previous !== null
            ? computeDelta(value, comparison.previous, polarity)
            : null
    const noComparison =
        comparison !== undefined && comparison.previous === null
    return (
        <article
            className='flex min-w-0 flex-col gap-2 rounded-xl bg-lucky-bg-tertiary p-4 transition-colors hover:bg-lucky-bg-active'
            data-metric={metric}
        >
            <div className='flex items-start justify-between gap-2'>
                <h3 className='type-body-sm font-bold text-lucky-text-secondary'>
                    {t(`admin.glossary.metrics.${metric}.label`)}
                </h3>
                <InfoHint metric={metric} />
            </div>
            <div className='flex flex-wrap items-baseline gap-x-2 gap-y-0.5'>
                <p className='text-[1.75rem] font-extrabold leading-none tracking-[-0.01em] tabular-nums text-lucky-text-primary'>
                    {display}
                </p>
                {delta && <DeltaBadge delta={delta} />}
                {noComparison && (
                    <span
                        className='inline-flex items-center gap-0.5 text-xs text-lucky-text-tertiary'
                        data-testid='no-comparison'
                    >
                        {t('admin.delta.none')}
                        <InfoHint
                            text={t('admin.delta.noneHelp')}
                            label={t('admin.delta.none')}
                        />
                    </span>
                )}
            </div>
            <p className='type-body-sm leading-snug text-lucky-text-tertiary'>
                {t(`admin.glossary.metrics.${metric}.short`)}
            </p>
        </article>
    )
}
