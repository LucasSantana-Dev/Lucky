import { useTranslation } from 'react-i18next'
import { type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type StatusBandTone =
    'success' | 'brand' | 'accent' | 'warning' | 'error' | 'muted'

export interface StatusBandTile {
    id?: string
    label: string
    status: string
    icon?: ReactNode
    tone?: StatusBandTone
}

const TONE_TEXT: Record<StatusBandTone, string> = {
    success: 'text-lucky-success',
    brand: 'text-lucky-brand-text',
    accent: 'text-lucky-brand-text',
    warning: 'text-lucky-warning',
    error: 'text-lucky-error-text',
    muted: 'text-lucky-text-tertiary',
}

interface SectionHeaderProps {
    title: string
    description?: string
    eyebrow?: string
    eyebrowIcon?: ReactNode
    actions?: ReactNode
    statusBand?: StatusBandTile[]
    className?: string
    headingLevel?: 1 | 2
}

export default function SectionHeader({
    title,
    description,
    eyebrow,
    eyebrowIcon,
    actions,
    statusBand,
    className,
    headingLevel = 1,
}: SectionHeaderProps) {
    const { t } = useTranslation()
    const Heading = headingLevel === 2 ? 'h2' : 'h1'
    return (
        <div className={cn('space-y-4', className)}>
            <header className='flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4'>
                <div className='min-w-0'>
                    {eyebrow && (
                        <p className='mb-1.5 type-meta inline-flex items-center gap-2 text-lucky-text-subtle'>
                            {eyebrowIcon && (
                                <span
                                    className='inline-flex h-4 w-4 shrink-0 items-center justify-center text-lucky-text-tertiary'
                                    aria-hidden='true'
                                >
                                    {eyebrowIcon}
                                </span>
                            )}
                            <span>{eyebrow}</span>
                        </p>
                    )}
                    <Heading className='type-h1 text-lucky-text-primary'>
                        {title}
                    </Heading>
                    {description && (
                        <p className='mt-2 type-body max-w-[65ch] text-lucky-text-secondary text-pretty'>
                            {description}
                        </p>
                    )}
                </div>
                {actions && (
                    <div className='flex flex-wrap gap-2 md:justify-end'>
                        {actions}
                    </div>
                )}
            </header>

            {statusBand && statusBand.length > 0 && (
                <div
                    className='grid grid-cols-2 gap-2 rounded-2xl border border-panel bg-sidebar p-2 md:grid-cols-4 md:p-1.5'
                    role='list'
                    aria-label={t('ui.nav.moduleStatus')}
                >
                    {statusBand.map((tile, index) => {
                        const toneClass = TONE_TEXT[tile.tone ?? 'muted']
                        return (
                            <div
                                key={
                                    tile.id ??
                                    `${tile.label}:${tile.status}:${index}`
                                }
                                role='listitem'
                                className='group flex min-h-[84px] items-center gap-3 rounded-xl border border-transparent bg-canvas/40 p-3.5 transition-colors hover:border-panel'
                            >
                                {tile.icon && (
                                    <span
                                        className={cn(
                                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-panel bg-elevated/90 transition-colors group-hover:bg-highlight',
                                            toneClass,
                                        )}
                                        aria-hidden='true'
                                    >
                                        {tile.icon}
                                    </span>
                                )}
                                <div className='min-w-0'>
                                    <p className='type-meta text-lucky-text-tertiary'>
                                        {tile.label}
                                    </p>
                                    <p
                                        className={cn(
                                            'mt-1.5 text-sm font-semibold leading-tight',
                                            toneClass,
                                        )}
                                    >
                                        {tile.status}
                                    </p>
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}
        </div>
    )
}
