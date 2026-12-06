import { useState } from 'react'
import * as Tooltip from '@radix-ui/react-tooltip'
import { Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { AdminMetricKey } from './adminGlossary'

/**
 * A small info button next to a number, column or chart. Hover, keyboard
 * focus or a tap opens a plain-language explanation taken from
 * admin.glossary.metrics.<key>.help (the same text the glossary shows).
 */
export default function InfoHint({
    metric,
    text,
    label,
    className,
}: Readonly<{
    /** Glossary entry to explain. */
    metric?: AdminMetricKey
    /** Free text instead of a glossary entry (health rules, scope). */
    text?: string
    /** What the button explains, for screen readers. */
    label?: string
    className?: string
}>) {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const body =
        text ?? (metric ? t(`admin.glossary.metrics.${metric}.help`) : '')
    const name =
        label ?? (metric ? t(`admin.glossary.metrics.${metric}.label`) : '')

    return (
        <Tooltip.Provider delayDuration={150}>
            <Tooltip.Root open={open} onOpenChange={setOpen}>
                <Tooltip.Trigger asChild>
                    <button
                        type='button'
                        aria-label={t('admin.hint.explain', { name })}
                        onClick={(e) => {
                            // A tap on touch screens toggles; do not sort or
                            // open the row the button sits in. preventDefault
                            // skips Radix's own close-on-click handler, which
                            // would undo the toggle.
                            e.preventDefault()
                            e.stopPropagation()
                            setOpen((v) => !v)
                        }}
                        className={cn(
                            'lucky-focus-visible inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-lucky-text-tertiary transition-colors hover:text-lucky-text-primary',
                            className,
                        )}
                    >
                        <Info className='h-3.5 w-3.5' aria-hidden='true' />
                    </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                    <Tooltip.Content
                        side='top'
                        align='center'
                        sideOffset={6}
                        collisionPadding={12}
                        className='z-50 max-w-[18rem] rounded-md border border-lucky-border-strong bg-lucky-surface-elevated px-3 py-2 type-body-sm normal-case tracking-normal text-lucky-text-primary shadow-lg'
                    >
                        {body}
                        <Tooltip.Arrow className='fill-lucky-surface-elevated' />
                    </Tooltip.Content>
                </Tooltip.Portal>
            </Tooltip.Root>
        </Tooltip.Provider>
    )
}
