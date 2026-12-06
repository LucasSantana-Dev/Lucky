import { useAdminFormat } from './useAdminFormat'

/** From here up a count is shortened (1,2 mi), with the exact one on hover. */
const COMPACT_FROM = 100_000

/** A count that stays narrow in a table cell. */
export default function CompactCount({ value }: Readonly<{ value: number }>) {
    const f = useAdminFormat()
    if (Math.abs(value) < COMPACT_FROM) return <>{f.number(value)}</>
    return <span title={f.number(value)}>{f.compact(value)}</span>
}
