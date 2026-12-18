import { useAdminFormat } from '@/components/Admin/useAdminFormat'

type Point = { t: string; value: number }

/**
 * Filled line over time for the public /stats page (no chart dependency).
 * The svg carries a text summary for screen readers.
 */
export default function LiveAreaChart({
    points,
    summary,
    height = 180,
}: Readonly<{ points: Point[]; summary: string; height?: number }>) {
    const f = useAdminFormat()
    const width = 600
    const pad = 8
    const max = Math.max(1, ...points.map((p) => p.value))
    const plotH = height - pad * 2
    const step = points.length > 1 ? width / (points.length - 1) : width
    const xy = points.map((p, i) => [
        points.length > 1 ? i * step : width / 2,
        pad + plotH - (p.value / max) * plotH,
    ])
    const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ')
    const area =
        xy.length > 0
            ? `${line} L${xy[xy.length - 1][0]},${pad + plotH} L${xy[0][0]},${pad + plotH} Z`
            : ''
    const first = points[0]
    const last = points[points.length - 1]

    return (
        <figure className='space-y-2'>
            <div className='flex items-start gap-2'>
                <span className='w-8 shrink-0 pt-0.5 text-right text-[10px] tabular-nums text-lucky-text-tertiary'>
                    {f.compact(max)}
                </span>
                <svg
                    viewBox={`0 0 ${width} ${height}`}
                    preserveAspectRatio='none'
                    className='w-full'
                    style={{ height }}
                    role='img'
                    aria-label={summary}
                >
                    <line
                        x1={0}
                        x2={width}
                        y1={pad + plotH}
                        y2={pad + plotH}
                        className='stroke-lucky-border-strong'
                        vectorEffect='non-scaling-stroke'
                    />
                    {area && <path d={area} className='fill-lucky-brand/20' />}
                    {line && (
                        <path
                            d={line}
                            className='fill-none stroke-lucky-brand'
                            strokeWidth={2}
                            vectorEffect='non-scaling-stroke'
                        />
                    )}
                </svg>
            </div>
            {first && last && (
                <div
                    className='ml-10 flex justify-between text-[10px] tabular-nums text-lucky-text-tertiary'
                    aria-hidden='true'
                >
                    <span>{f.clock(first.t)}</span>
                    <span>{f.clock(last.t)}</span>
                </div>
            )}
        </figure>
    )
}
