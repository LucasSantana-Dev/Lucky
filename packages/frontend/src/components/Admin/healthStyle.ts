import {
    AlertTriangle,
    CheckCircle2,
    CircleDashed,
    CirclePause,
    CirclePlus,
    FlaskConical,
    LogOut,
    Moon,
    type LucideIcon,
} from 'lucide-react'
import type { AdminServerHealth } from '@lucky/shared/constants'

/** Color, icon and bar fill per health state. Color never stands alone. */
export const HEALTH_STYLE: Record<
    AdminServerHealth,
    { icon: LucideIcon; badge: string; fill: string }
> = {
    active: {
        icon: CheckCircle2,
        badge: 'border-lucky-success/30 bg-lucky-success/10 text-lucky-success',
        fill: 'bg-lucky-success',
    },
    testing: {
        icon: FlaskConical,
        badge: 'border-lucky-info/30 bg-lucky-info/10 text-lucky-info',
        fill: 'bg-lucky-info',
    },
    new: {
        icon: CirclePlus,
        badge: 'border-lucky-brand/30 bg-lucky-brand/10 text-lucky-brand-text',
        fill: 'bg-lucky-brand',
    },
    at_risk: {
        icon: AlertTriangle,
        badge: 'border-lucky-warning/30 bg-lucky-warning/10 text-lucky-warning',
        fill: 'bg-lucky-warning',
    },
    dormant: {
        icon: Moon,
        badge: 'border-lucky-accent-soft/30 bg-lucky-accent-soft/10 text-lucky-accent-soft',
        fill: 'bg-lucky-accent-soft',
    },
    inactive: {
        icon: CirclePause,
        badge: 'border-lucky-border-strong bg-lucky-bg-active text-lucky-text-secondary',
        fill: 'bg-lucky-text-tertiary',
    },
    never_played: {
        icon: CircleDashed,
        badge: 'border-lucky-border bg-lucky-bg-tertiary text-lucky-text-tertiary',
        fill: 'bg-lucky-border-strong',
    },
    left: {
        icon: LogOut,
        badge: 'border-lucky-error/30 bg-lucky-error/10 text-lucky-error-text',
        fill: 'bg-lucky-error',
    },
}
