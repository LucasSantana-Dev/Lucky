import { useTranslation } from 'react-i18next'
import { Loader2, Music2, Play } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
    formatSuggestionDuration,
    type TrackCombobox,
} from '@/hooks/useTrackCombobox'

/** The list of songs under a search field, driven by useTrackCombobox. */
export function TrackSuggestionList({
    combobox,
    className,
}: {
    combobox: TrackCombobox
    className?: string
}) {
    const { t } = useTranslation()
    const { tracks, isLoading, expanded, activeIndex, listId } = combobox
    if (!expanded) return null

    return (
        <ul
            id={listId}
            role='listbox'
            aria-label={t('trackSuggestions.label')}
            className={cn(
                'absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-lg border border-lucky-border bg-lucky-bg-secondary py-1 shadow-lg',
                className,
            )}
            // Keeps focus in the field, so picking does not blur it first.
            onMouseDown={(e) => e.preventDefault()}
        >
            {tracks.length === 0 && isLoading ? (
                <li className='flex items-center gap-2 px-3 py-2 type-meta text-lucky-text-secondary'>
                    <Loader2
                        className='h-4 w-4 animate-spin'
                        aria-hidden='true'
                    />
                    {t('trackSuggestions.loading')}
                </li>
            ) : null}
            {tracks.map((track, index) => {
                const duration = formatSuggestionDuration(track.durationMs)
                return (
                    <li
                        key={track.url}
                        id={`${listId}-${index}`}
                        role='option'
                        aria-selected={index === activeIndex}
                        onMouseEnter={() => combobox.setActiveIndex(index)}
                        onClick={() => combobox.pick(track)}
                        // Focus stays in the field, whose arrows and Enter
                        // drive the list; this covers an option focused by
                        // assistive tech.
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                combobox.pick(track, e.shiftKey)
                            }
                        }}
                        className={cn(
                            'flex cursor-pointer items-center gap-3 px-3 py-2',
                            index === activeIndex && 'bg-lucky-bg-active',
                        )}
                    >
                        {track.imageUrl ? (
                            <img
                                src={track.imageUrl}
                                alt=''
                                loading='lazy'
                                decoding='async'
                                className='h-10 w-10 shrink-0 rounded object-cover'
                            />
                        ) : (
                            <span className='flex h-10 w-10 shrink-0 items-center justify-center rounded bg-lucky-bg-tertiary'>
                                <Music2
                                    className='h-4 w-4 text-lucky-text-secondary'
                                    aria-hidden='true'
                                />
                            </span>
                        )}
                        <span className='min-w-0 flex-1'>
                            <span className='block truncate type-body text-lucky-text-primary'>
                                {track.title}
                            </span>
                            <span className='block truncate type-meta text-lucky-text-secondary'>
                                {track.album
                                    ? `${track.artist} · ${track.album}`
                                    : track.artist}
                            </span>
                        </span>
                        {duration ? (
                            <span className='shrink-0 type-meta tabular-nums text-lucky-text-secondary'>
                                {duration}
                            </span>
                        ) : null}
                        {/* Keyboard users get this with Shift+Enter, so the
                            button stays out of the tab order. */}
                        <button
                            type='button'
                            tabIndex={-1}
                            aria-label={t('trackSuggestions.playNowLabel', {
                                title: track.title,
                            })}
                            title={t('trackSuggestions.playNowHint')}
                            onClick={(e) => {
                                e.stopPropagation()
                                combobox.pick(track, true)
                            }}
                            className={cn(
                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white transition-opacity hover:opacity-90 focus-visible:opacity-100',
                                // Always shown on touch screens; on wider
                                // ones it appears on the highlighted row.
                                index !== activeIndex && 'sm:opacity-0',
                            )}
                        >
                            <Play
                                className='h-4 w-4 fill-current'
                                aria-hidden='true'
                            />
                        </button>
                    </li>
                )
            })}
        </ul>
    )
}
