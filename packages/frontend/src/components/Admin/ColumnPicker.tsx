import { useEffect, useId, useRef, useState } from 'react'
import { Eye } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Button from '@/components/ui/Button'
import type { DataTableColumn } from './dataTableCore'

/**
 * The "Columns" menu of a table: one checkbox per column, ticked when it is
 * on screen. Plain React, no popover library: it opens below the button and
 * closes on Escape, on a click outside or on the button again.
 */
export default function ColumnPicker<T>({
    columns,
    visible,
    onToggle,
    onReset,
    canReset,
}: Readonly<{
    columns: DataTableColumn<T>[]
    /** Ids drawn right now. */
    visible: ReadonlySet<string>
    onToggle: (id: string, show: boolean) => void
    onReset: () => void
    canReset: boolean
}>) {
    const { t } = useTranslation()
    const [open, setOpen] = useState(false)
    const rootRef = useRef<HTMLDivElement>(null)
    const buttonRef = useRef<HTMLButtonElement>(null)
    const panelId = useId()

    useEffect(() => {
        if (!open) return
        const onPointer = (e: PointerEvent) => {
            if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
        }
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setOpen(false)
                buttonRef.current?.focus()
            }
        }
        document.addEventListener('pointerdown', onPointer)
        document.addEventListener('keydown', onKey)
        return () => {
            document.removeEventListener('pointerdown', onPointer)
            document.removeEventListener('keydown', onKey)
        }
    }, [open])

    const drawable = columns.filter((c) => !c.csvOnly)
    const shownCount = drawable.filter((c) => visible.has(c.id)).length

    return (
        <div ref={rootRef} className='relative'>
            <Button
                ref={buttonRef}
                variant='secondary'
                size='sm'
                className='h-8'
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => setOpen((v) => !v)}
            >
                <Eye className='h-3.5 w-3.5' aria-hidden='true' />
                {t('admin.table.columns')}
            </Button>
            {open && (
                <div
                    id={panelId}
                    role='group'
                    aria-label={t('admin.table.columns')}
                    className='absolute right-0 top-full z-30 mt-1 w-64 rounded-lg border border-lucky-border-strong bg-lucky-bg-secondary p-2 shadow-lg'
                >
                    <p className='px-1.5 pb-2 type-meta text-lucky-text-tertiary'>
                        {t('admin.table.columnsHint')}
                    </p>
                    <ul className='scrollbar-thin max-h-72 space-y-0.5 overflow-y-auto'>
                        {drawable.map((c) => {
                            const on = visible.has(c.id)
                            return (
                                <li key={c.id}>
                                    <label className='flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm text-lucky-text-secondary hover:bg-lucky-bg-tertiary hover:text-lucky-text-primary'>
                                        <input
                                            type='checkbox'
                                            checked={on}
                                            // The last column on screen stays.
                                            disabled={on && shownCount <= 1}
                                            onChange={(e) =>
                                                onToggle(c.id, e.target.checked)
                                            }
                                            className='lucky-focus-visible h-4 w-4 accent-lucky-brand'
                                        />
                                        <span className='truncate'>
                                            {c.header}
                                        </span>
                                    </label>
                                </li>
                            )
                        })}
                    </ul>
                    <div className='mt-2 border-t border-lucky-border pt-2'>
                        <button
                            type='button'
                            disabled={!canReset}
                            onClick={onReset}
                            className='lucky-focus-visible w-full rounded-md px-1.5 py-1 text-left text-xs font-semibold text-lucky-brand-text hover:underline disabled:cursor-default disabled:text-lucky-text-tertiary disabled:no-underline'
                        >
                            {t('admin.table.columnsReset')}
                        </button>
                    </div>
                </div>
            )}
        </div>
    )
}
