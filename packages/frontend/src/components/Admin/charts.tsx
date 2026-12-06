import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { useAdminFormat } from './useAdminFormat'
import { axisTicks } from './chartTicks'

/**
 * Hand-drawn charts for the admin panel (no chart dependency). Each one has
 * a text summary for screen readers and a <title> per bar for hover.
 */

export type ChartSeries = {
    label: string
    /** Tailwind fill class, e.g. fill-lucky-brand. */
    fill: string
    /** Tailwind bg class for the legend swatch. */
    swatch: string
    values: number[]
}

function Legend({ series }: Readonly<{ series: ChartSeries[] }>) {
    return (
        <ul className='flex flex-wrap gap-x-4 gap-y-1'>
            {series.map((s) => (
                <li
                    key={s.label}
                    className='flex items-center gap-1.5 text-xs text-lucky-text-secondary'
                >
                    <span
                        className={cn('h-2.5 w-2.5 rounded-[2px]', s.swatch)}
                        aria-hidden='true'
                    />
                    {s.label}
                </li>
            ))}
        </ul>
    )
}

/** Bucket labels, each centred under its own bar. */
function AxisLabels({
    labels,
    className,
}: Readonly<{ labels: string[]; className?: string }>) {
    const n = labels.length
    return (
        <div
            className={cn(
                'relative h-3.5 text-[10px] tabular-nums text-lucky-text-tertiary',
                className,
            )}
            aria-hidden='true'
        >
            {axisTicks(n).map((i) => (
                <span
                    key={i}
                    className='absolute top-0 -translate-x-1/2 whitespace-nowrap'
                    style={{ left: `${((i + 0.5) / n) * 100}%` }}
                >
                    {labels[i]}
                </span>
            ))}
        </div>
    )
}

/**
 * Bars per bucket. With two series the second is drawn inside the first,
 * which suits a subset (servers that played inside active servers).
 */
export function BarChart({
    labels,
    series,
    height = 140,
    summary,
}: Readonly<{
    labels: string[]
    series: ChartSeries[]
    height?: number
    summary: string
}>) {
    const f = useAdminFormat()
    const n = labels.length
    const max = Math.max(1, ...series.flatMap((s) => s.values))
    const width = 600
    const pad = { top: 8, bottom: 18, left: 0, right: 0 }
    const plotH = height - pad.top - pad.bottom
    const slot = n > 0 ? width / n : width
    const barW = Math.max(1, slot * 0.72)

    return (
        <figure className='space-y-2'>
            <div className='flex items-start gap-2'>
                <span className='w-8 shrink-0 pt-0.5 text-right text-[10px] tabular-nums text-lucky-text-tertiary'>
                    {f.compact(max)}
                </span>
                <svg
                    viewBox={`0 0 ${width} ${height}`}
                    preserveAspectRatio='none'
                    className='h-[140px] w-full'
                    role='img'
                    aria-label={summary}
                    style={{ height }}
                >
                    <line
                        x1={0}
                        x2={width}
                        y1={pad.top}
                        y2={pad.top}
                        className='stroke-lucky-border'
                        strokeDasharray='3 4'
                        vectorEffect='non-scaling-stroke'
                    />
                    <line
                        x1={0}
                        x2={width}
                        y1={pad.top + plotH}
                        y2={pad.top + plotH}
                        className='stroke-lucky-border-strong'
                        vectorEffect='non-scaling-stroke'
                    />
                    {labels.map((label, i) => {
                        const x = i * slot + (slot - barW) / 2
                        return (
                            <g key={`${label}-${i}`}>
                                {series.map((s, si) => {
                                    const v = s.values[i] ?? 0
                                    const h = (v / max) * plotH
                                    const inset = si === 0 ? 0 : barW * 0.22
                                    return (
                                        <rect
                                            key={s.label}
                                            x={x + inset}
                                            y={pad.top + plotH - h}
                                            width={Math.max(
                                                1,
                                                barW - inset * 2,
                                            )}
                                            height={h}
                                            className={s.fill}
                                        >
                                            <title>{`${label}: ${s.label} ${f.number(v)}`}</title>
                                        </rect>
                                    )
                                })}
                            </g>
                        )
                    })}
                </svg>
            </div>
            <AxisLabels labels={labels} className='ml-10' />
            {series.length > 1 && (
                <figcaption className='ml-10'>
                    <Legend series={series} />
                </figcaption>
            )}
        </figure>
    )
}

/** Gains above the axis, losses below (servers joined vs left). */
export function DivergingBars({
    labels,
    up,
    down,
    summary,
    upLabel,
    downLabel,
}: Readonly<{
    labels: string[]
    up: number[]
    down: number[]
    summary: string
    upLabel: string
    downLabel: string
}>) {
    const f = useAdminFormat()
    const n = labels.length
    const max = Math.max(1, ...up, ...down)
    const width = 600
    const height = 96
    const mid = height / 2
    const slot = n > 0 ? width / n : width
    const barW = Math.max(1, slot * 0.6)
    return (
        <figure className='space-y-2'>
            <svg
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio='none'
                className='h-24 w-full'
                role='img'
                aria-label={summary}
            >
                <line
                    x1={0}
                    x2={width}
                    y1={mid}
                    y2={mid}
                    className='stroke-lucky-border-strong'
                    vectorEffect='non-scaling-stroke'
                />
                {labels.map((label, i) => {
                    const x = i * slot + (slot - barW) / 2
                    const hu = ((up[i] ?? 0) / max) * (mid - 4)
                    const hd = ((down[i] ?? 0) / max) * (mid - 4)
                    return (
                        <g key={`${label}-${i}`}>
                            <rect
                                x={x}
                                y={mid - hu}
                                width={barW}
                                height={hu}
                                className='fill-lucky-success'
                            >
                                <title>{`${label}: ${upLabel} ${f.number(up[i] ?? 0)}`}</title>
                            </rect>
                            <rect
                                x={x}
                                y={mid}
                                width={barW}
                                height={hd}
                                className='fill-lucky-error'
                            >
                                <title>{`${label}: ${downLabel} ${f.number(down[i] ?? 0)}`}</title>
                            </rect>
                        </g>
                    )
                })}
            </svg>
            <AxisLabels labels={labels} />
            <figcaption>
                <Legend
                    series={[
                        {
                            label: `${upLabel} (${f.number(up.reduce((a, b) => a + b, 0))})`,
                            fill: '',
                            swatch: 'bg-lucky-success',
                            values: [],
                        },
                        {
                            label: `${downLabel} (${f.number(down.reduce((a, b) => a + b, 0))})`,
                            fill: '',
                            swatch: 'bg-lucky-error',
                            values: [],
                        },
                    ]}
                />
            </figcaption>
        </figure>
    )
}

/** Labelled horizontal bars, widest value = full width. */
export function HorizontalBars({
    items,
    format,
    barClass = 'bg-lucky-brand',
}: Readonly<{
    items: Array<{ label: string; value: number }>
    format?: (v: number) => string
    barClass?: string
}>) {
    const f = useAdminFormat()
    const fmt = format ?? f.number
    const max = Math.max(1, ...items.map((i) => i.value))
    const total = items.reduce((sum, i) => sum + i.value, 0)
    return (
        <ul className='space-y-2'>
            {items.map((item) => (
                <li key={item.label} className='space-y-1'>
                    <div className='flex items-baseline justify-between gap-3 text-xs'>
                        <span className='min-w-0 truncate text-lucky-text-secondary'>
                            {item.label}
                        </span>
                        <span className='shrink-0 tabular-nums text-lucky-text-primary'>
                            {fmt(item.value)}
                            {total > 0 && (
                                <span className='ml-1.5 text-lucky-text-tertiary'>
                                    {f.rate(item.value / total, 0)}
                                </span>
                            )}
                        </span>
                    </div>
                    <div className='h-1.5 w-full rounded-full bg-lucky-bg-tertiary'>
                        <div
                            className={cn('h-full rounded-full', barClass)}
                            style={{ width: `${(item.value / max) * 100}%` }}
                        />
                    </div>
                </li>
            ))}
        </ul>
    )
}

/** Funnel steps with the share kept from the step before. */
export function Funnel({
    steps,
}: Readonly<{
    steps: Array<{ key: string; label: string; value: number }>
}>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    // Widths are relative to the largest step: joins can outnumber tracked
    // clicks (direct invites), and no bar may grow past its panel.
    const largest = Math.max(1, ...steps.map((s) => s.value))
    return (
        <ol className='space-y-3'>
            {steps.map((step, i) => {
                const prev = i > 0 ? steps[i - 1].value : null
                const conversion =
                    prev !== null && prev > 0 ? step.value / prev : null
                return (
                    <li key={step.key} data-step={step.key}>
                        <div className='mb-1 flex flex-wrap items-baseline justify-between gap-2'>
                            <span className='text-sm text-lucky-text-primary'>
                                <span className='mr-2 font-mono text-xs text-lucky-text-tertiary'>
                                    {i + 1}
                                </span>
                                {step.label}
                            </span>
                            <span className='flex items-baseline gap-3 tabular-nums'>
                                <span className='font-mono text-base font-semibold text-lucky-text-primary'>
                                    {f.number(step.value)}
                                </span>
                                {i > 0 && (
                                    <span className='text-xs text-lucky-text-tertiary'>
                                        {conversion === null
                                            ? t('admin.acquisition.noBase')
                                            : t(
                                                  'admin.acquisition.fromPrevious',
                                                  {
                                                      pct: f.rate(conversion),
                                                  },
                                              )}
                                    </span>
                                )}
                            </span>
                        </div>
                        <div className='h-6 w-full rounded-sm bg-lucky-bg-tertiary'>
                            <div
                                className='h-full rounded-sm bg-lucky-brand-strong'
                                style={{
                                    width: `${Math.max(0.5, (step.value / largest) * 100)}%`,
                                }}
                            />
                        </div>
                    </li>
                )
            })}
        </ol>
    )
}
