import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import { TrackSuggestionList } from '@/components/Music/TrackSuggestions'
import { useTrackCombobox } from '@/hooks/useTrackCombobox'
import type { TrackSuggestion } from '@/types'

/**
 * Search field in the dashboard header. Sends the query to the player page,
 * which fills its search box with it so one click queues the song. Picking
 * one of the songs offered while typing queues it right away; its play
 * button (or Shift+Enter) plays it now, skipping the current song.
 */
export default function HeaderSearch() {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const [query, setQuery] = useState('')

    const onPick = useCallback(
        (track: TrackSuggestion, now: boolean) => {
            navigate(
                `/music?q=${encodeURIComponent(track.url)}&play=${now ? 'now' : '1'}`,
            )
            setQuery('')
        },
        [navigate],
    )
    const combobox = useTrackCombobox({ query, onPick })

    return (
        <form
            role='search'
            aria-label={t('headerSearch.label')}
            className='hidden min-w-0 flex-1 md:flex md:max-w-md'
            onSubmit={(e) => {
                e.preventDefault()
                const q = query.trim()
                if (!q) return
                combobox.close()
                navigate(`/music?q=${encodeURIComponent(q)}`)
                setQuery('')
            }}
        >
            <div className='relative w-full'>
                <label className='relative flex w-full items-center'>
                    <span className='sr-only'>{t('headerSearch.label')}</span>
                    <Search
                        className='pointer-events-none absolute left-3 h-4 w-4 text-lucky-text-subtle'
                        aria-hidden='true'
                    />
                    <input
                        id='header-search'
                        type='search'
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value)
                            combobox.onType()
                        }}
                        placeholder={t('headerSearch.placeholder')}
                        autoComplete='off'
                        className='lucky-focus-visible h-10 w-full rounded-full border border-transparent bg-lucky-bg-active pl-9 pr-4 text-sm text-lucky-text-primary placeholder:text-lucky-text-subtle hover:border-lucky-border-strong focus:border-lucky-border-strong'
                        {...combobox.inputProps}
                    />
                </label>
                <TrackSuggestionList combobox={combobox} />
            </div>
        </form>
    )
}
