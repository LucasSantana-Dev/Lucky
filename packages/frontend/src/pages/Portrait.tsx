import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, ImageOff, Loader2, Music, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api } from '@/services/api'
import type { PortraitResult } from '@/services/portraitApi'
import SectionHeader from '@/components/ui/SectionHeader'
import EmptyState from '@/components/ui/EmptyState'
import Button from '@/components/ui/Button'
import AchievementsShelf from '@/components/achievements/AchievementsShelf'

export const PORTRAIT_FILE_NAME = 'lucky-portrait.jpg'

const LINK_BUTTON =
    'inline-flex items-center justify-center gap-2 rounded-md bg-lucky-brand-strong px-5 py-2.5 text-base font-medium text-white transition-colors hover:bg-lucky-brand-deep lucky-focus-visible'

type State =
    | { kind: 'loading' }
    | { kind: 'error' }
    | Exclude<PortraitResult, { kind: 'ready' }>
    | { kind: 'ready'; url: string; unlockedUntil: Date | null }

/**
 * The member's music portrait, the same card `/portrait` sends in Discord,
 * with a download link. A top.gg vote unlocks it for 12 hours.
 */
export default function PortraitPage() {
    const { t, i18n } = useTranslation('portrait')
    const [state, setState] = useState<State>({ kind: 'loading' })
    const language = i18n.resolvedLanguage ?? i18n.language

    // Only the latest request may set the state: an older answer that
    // arrives late (or after leaving the page) is dropped.
    const latest = useRef(0)
    useEffect(
        () => () => {
            latest.current += 1
        },
        [],
    )

    const load = useCallback(async () => {
        const request = ++latest.current
        setState({ kind: 'loading' })
        try {
            const result = await api.portrait.get(language)
            if (request !== latest.current) return
            if (result.kind === 'ready') {
                setState({
                    kind: 'ready',
                    url: URL.createObjectURL(result.image),
                    unlockedUntil: result.unlockedUntil,
                })
            } else {
                setState(result)
            }
        } catch {
            if (request === latest.current) setState({ kind: 'error' })
        }
    }, [language])

    useEffect(() => {
        void load()
    }, [load])

    const readyUrl = state.kind === 'ready' ? state.url : null
    useEffect(
        () => () => {
            if (readyUrl) URL.revokeObjectURL(readyUrl)
        },
        [readyUrl],
    )

    const retry = (
        <Button variant='secondary' onClick={() => void load()}>
            <RefreshCw className='h-4 w-4' aria-hidden='true' />
            {t('retry')}
        </Button>
    )

    return (
        <div className='space-y-6'>
            <SectionHeader
                eyebrow={t('eyebrow')}
                title={t('title')}
                description={t('description')}
            />

            {/* Free for everyone: shows with or without the vote. */}
            <AchievementsShelf language={language} />

            {state.kind === 'loading' && (
                <section
                    className='surface-panel flex min-h-[320px] flex-col items-center justify-center gap-3 p-8'
                    aria-busy='true'
                >
                    <Loader2
                        className='h-8 w-8 animate-spin text-lucky-text-tertiary'
                        aria-hidden='true'
                    />
                    <p className='type-body-sm text-lucky-text-secondary'>
                        {t('loading')}
                    </p>
                </section>
            )}

            {state.kind === 'ready' && (
                <section className='surface-panel space-y-5 p-6'>
                    <img
                        src={state.url}
                        alt={t('imageAlt')}
                        className='mx-auto w-full max-w-md rounded-xl shadow-lg'
                    />
                    <div className='flex flex-col items-center gap-3'>
                        <a
                            href={state.url}
                            download={PORTRAIT_FILE_NAME}
                            className={LINK_BUTTON}
                        >
                            <Download className='h-5 w-5' aria-hidden='true' />
                            {t('download')}
                        </a>
                        {state.unlockedUntil && (
                            <p className='type-body-sm text-lucky-text-tertiary'>
                                {t('unlockedUntil', {
                                    time: new Intl.DateTimeFormat(language, {
                                        day: '2-digit',
                                        month: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    }).format(state.unlockedUntil),
                                })}
                            </p>
                        )}
                    </div>
                </section>
            )}

            {state.kind === 'locked' && (
                <EmptyState
                    icon={<Music className='h-8 w-8' aria-hidden='true' />}
                    title={t('lockedTitle')}
                    description={t('lockedDescription')}
                    action={
                        <div className='flex flex-wrap items-center justify-center gap-3'>
                            <a
                                href={state.voteUrl}
                                target='_blank'
                                rel='noopener noreferrer'
                                className={LINK_BUTTON}
                            >
                                {t('voteButton')}
                            </a>
                            <Button
                                variant='secondary'
                                onClick={() => void load()}
                            >
                                {t('votedButton')}
                            </Button>
                        </div>
                    }
                />
            )}

            {state.kind === 'not_enough' && (
                <EmptyState
                    icon={<Music className='h-8 w-8' aria-hidden='true' />}
                    title={t('notEnoughTitle')}
                    description={t('notEnoughDescription', {
                        count: state.plays,
                        min: state.min,
                    })}
                />
            )}

            {(state.kind === 'unavailable' || state.kind === 'error') && (
                <EmptyState
                    icon={<ImageOff className='h-8 w-8' aria-hidden='true' />}
                    title={t('unavailableTitle')}
                    description={t('unavailableDescription')}
                    action={retry}
                />
            )}
        </div>
    )
}
