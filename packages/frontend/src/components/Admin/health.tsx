import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { AdminServerHealth } from '@lucky/shared/constants'
import { cn } from '@/lib/utils'
import { useAdminFormat } from './useAdminFormat'
import { ADMIN_HEALTH_STATES } from './adminGlossary'
import InfoHint from './InfoHint'
import { HEALTH_STYLE } from './healthStyle'

/**
 * A health state with its icon. By default an info button explains the
 * rule, so keyboard and screen reader users get it too; the glossary turns
 * it off because it prints the rule next to the badge.
 */
export function HealthBadge({
    health,
    withHint = true,
}: Readonly<{
    health: AdminServerHealth
    withHint?: boolean
}>) {
    const { t } = useTranslation()
    const style = HEALTH_STYLE[health]
    const Icon = style.icon
    const label = t(`admin.glossary.health.${health}.label`)
    return (
        <span className='inline-flex items-center gap-1'>
            <span
                className={cn(
                    'inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs font-semibold',
                    style.badge,
                )}
            >
                <Icon className='h-3 w-3' aria-hidden='true' />
                {label}
            </span>
            {withHint && (
                <InfoHint
                    text={t(`admin.glossary.health.${health}.rule`)}
                    label={label}
                />
            )}
        </span>
    )
}

/**
 * One stacked bar with every health state, plus a legend whose items link
 * to the Servers page filtered by that state.
 */
export function HealthBar({
    health,
    linkFor,
}: Readonly<{
    health: Record<AdminServerHealth, number>
    /** Href of the Servers page filtered by one state. */
    linkFor: (state: AdminServerHealth) => string
}>) {
    const { t } = useTranslation()
    const f = useAdminFormat()
    const total = ADMIN_HEALTH_STATES.reduce(
        (sum, s) => sum + (health[s] ?? 0),
        0,
    )
    return (
        <div className='space-y-3'>
            <div
                className='flex h-3 w-full overflow-hidden rounded-sm bg-lucky-bg-tertiary'
                role='img'
                aria-label={ADMIN_HEALTH_STATES.map((s) => {
                    const name = t(`admin.glossary.health.${s}.label`)
                    return `${name}: ${f.number(health[s] ?? 0)}`
                }).join(', ')}
            >
                {total > 0 &&
                    ADMIN_HEALTH_STATES.filter((s) => (health[s] ?? 0) > 0).map(
                        (s) => (
                            <span
                                key={s}
                                className={cn(
                                    'h-full border-r border-lucky-bg-secondary last:border-r-0',
                                    HEALTH_STYLE[s].fill,
                                )}
                                style={{
                                    width: `${((health[s] ?? 0) / total) * 100}%`,
                                }}
                            />
                        ),
                    )}
            </div>
            <ul className='grid grid-cols-2 gap-x-4 gap-y-1.5'>
                {ADMIN_HEALTH_STATES.map((s) => {
                    const Icon = HEALTH_STYLE[s].icon
                    const count = health[s] ?? 0
                    return (
                        <li key={s} className='flex items-center gap-1'>
                            <Link
                                to={linkFor(s)}
                                data-health={s}
                                className='lucky-focus-visible group flex min-w-0 flex-1 items-center gap-1.5 rounded-sm px-1 py-0.5 hover:bg-lucky-bg-active'
                            >
                                <span
                                    className={cn(
                                        'h-2.5 w-2.5 shrink-0 rounded-[2px]',
                                        HEALTH_STYLE[s].fill,
                                    )}
                                    aria-hidden='true'
                                />
                                <Icon
                                    className='h-3 w-3 shrink-0 text-lucky-text-tertiary'
                                    aria-hidden='true'
                                />
                                <span className='truncate text-xs text-lucky-text-secondary group-hover:text-lucky-text-primary'>
                                    {t(`admin.glossary.health.${s}.label`)}
                                </span>
                                <span className='ml-auto text-xs font-semibold tabular-nums text-lucky-text-primary'>
                                    {f.number(count)}
                                </span>
                            </Link>
                            <InfoHint
                                text={t(`admin.glossary.health.${s}.rule`)}
                                label={t(`admin.glossary.health.${s}.label`)}
                            />
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}
