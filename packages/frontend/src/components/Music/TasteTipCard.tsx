import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Headphones, X } from 'lucide-react'
import { api } from '@/services/api'

/** Same threshold as the one-time tip the bot sends in Discord. */
export const TASTE_TIP_MIN_PLAYS = 50

const storageKey = (guildId: string) => `lucky.tasteTip.dismissed.${guildId}`

function wasDismissed(guildId: string): boolean {
    try {
        return window.localStorage.getItem(storageKey(guildId)) === '1'
    } catch {
        return false
    }
}

function rememberDismissed(guildId: string): void {
    try {
        window.localStorage.setItem(storageKey(guildId), '1')
    } catch {
        // Private mode or blocked storage: the card just shows up again.
    }
}

interface TasteTipCardProps {
    guildId: string
}

/**
 * The dashboard side of the 50-song tip: once a server has played 50 songs,
 * shows how to teach autoplay from here, until the viewer closes it.
 */
export default function TasteTipCard({ guildId }: TasteTipCardProps) {
    const { t } = useTranslation()
    // The server the card was opened for, so a guild switch never shows the
    // previous server's tip while the new count loads.
    const [shownFor, setShownFor] = useState<string | null>(null)
    const visible = shownFor === guildId

    useEffect(() => {
        let mounted = true
        if (wasDismissed(guildId)) return

        api.trackHistory
            .getHistory(guildId, 1, 0)
            .then((res) => {
                if (mounted && res.data.total >= TASTE_TIP_MIN_PLAYS) {
                    setShownFor(guildId)
                }
            })
            .catch(() => {
                // A tip is optional: stay hidden when the count is unknown.
            })

        return () => {
            mounted = false
        }
    }, [guildId])

    if (!visible) return null

    const dismiss = () => {
        rememberDismissed(guildId)
        setShownFor(null)
    }

    return (
        <section
            aria-labelledby='taste-tip-title'
            className='relative rounded-xl border border-lucky-border bg-lucky-bg-active p-4 pr-12'
        >
            <button
                type='button'
                onClick={dismiss}
                aria-label={t('music.tasteTip.dismiss')}
                className='lucky-focus-visible absolute right-3 top-3 rounded-md p-1 text-lucky-text-tertiary transition-colors hover:bg-lucky-border hover:text-lucky-text-primary'
            >
                <X className='h-4 w-4' aria-hidden='true' />
            </button>
            <h2
                id='taste-tip-title'
                className='flex items-center gap-2 type-title text-lucky-text-primary'
            >
                <Headphones
                    className='h-5 w-5 text-lucky-brand-text'
                    aria-hidden='true'
                />
                {t('music.tasteTip.title')}
            </h2>
            <p className='mt-1 type-body-sm text-lucky-text-secondary'>
                {t('music.tasteTip.intro')}
            </p>
            <ul className='mt-3 space-y-1.5 type-body-sm text-lucky-text-secondary'>
                <li>{t('music.tasteTip.votes')}</li>
                <li>{t('music.tasteTip.discord')}</li>
            </ul>
            <div className='mt-3 flex flex-wrap items-center gap-3'>
                <Link
                    to='/music/artists'
                    className='lucky-focus-visible inline-flex items-center gap-1.5 rounded-md bg-lucky-brand-strong px-3.5 py-2 type-body-sm font-semibold text-white transition-colors hover:bg-lucky-brand-deep'
                >
                    {t('music.tasteTip.artists')}
                </Link>
                <button
                    type='button'
                    onClick={dismiss}
                    className='lucky-focus-visible type-body-sm text-lucky-text-secondary underline-offset-2 hover:text-lucky-text-primary hover:underline'
                >
                    {t('music.tasteTip.gotIt')}
                </button>
            </div>
        </section>
    )
}
