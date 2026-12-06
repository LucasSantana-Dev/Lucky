import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/** Guild icon, or its initials when it has none. */
export function GuildIcon({
    name,
    iconUrl,
    size = 'sm',
}: Readonly<{
    name: string
    iconUrl: string | null
    size?: 'sm' | 'lg'
}>) {
    const box = size === 'lg' ? 'h-12 w-12 text-base' : 'h-7 w-7 text-[10px]'
    if (iconUrl) {
        return (
            <img
                src={iconUrl}
                alt=''
                className={cn('shrink-0 rounded-full object-cover', box)}
                loading='lazy'
            />
        )
    }
    const initials = name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase())
        .join('')
    return (
        <span
            aria-hidden='true'
            className={cn(
                'flex shrink-0 items-center justify-center rounded-full bg-lucky-bg-active font-semibold text-lucky-text-secondary',
                box,
            )}
        >
            {initials || '?'}
        </span>
    )
}

/** A Discord id in mono with a copy button. */
export function CopyId({ id }: Readonly<{ id: string }>) {
    const { t } = useTranslation()
    const [copied, setCopied] = useState(false)
    return (
        <span className='inline-flex items-center gap-1'>
            <span className='font-mono text-[11px] text-lucky-text-tertiary'>
                {id}
            </span>
            <button
                type='button'
                aria-label={t('admin.servers.copyId')}
                title={t('admin.servers.copyId')}
                onClick={(e) => {
                    e.stopPropagation()
                    void navigator.clipboard
                        ?.writeText(id)
                        .then(() => {
                            setCopied(true)
                            setTimeout(() => setCopied(false), 1500)
                        })
                        // Clipboard denied: the id stays on screen to select.
                        .catch(() => undefined)
                }}
                className='lucky-focus-visible inline-flex h-5 w-5 items-center justify-center rounded-sm text-lucky-text-tertiary hover:text-lucky-text-primary'
            >
                {copied ? (
                    <Check className='h-3 w-3' aria-hidden='true' />
                ) : (
                    <Copy className='h-3 w-3' aria-hidden='true' />
                )}
            </button>
        </span>
    )
}
