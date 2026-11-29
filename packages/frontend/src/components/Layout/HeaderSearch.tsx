import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'

/**
 * Search field in the dashboard header. Sends the query to the player page,
 * which fills its search box with it so one click queues the song.
 */
export default function HeaderSearch() {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const [query, setQuery] = useState('')

    return (
        <form
            role='search'
            aria-label={t('headerSearch.label')}
            className='hidden min-w-0 flex-1 md:flex md:max-w-md'
            onSubmit={(e) => {
                e.preventDefault()
                const q = query.trim()
                if (!q) return
                navigate(`/music?q=${encodeURIComponent(q)}`)
                setQuery('')
            }}
        >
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
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('headerSearch.placeholder')}
                    className='lucky-focus-visible h-10 w-full rounded-full border border-lucky-border bg-lucky-bg-secondary pl-9 pr-4 text-sm text-lucky-text-primary placeholder:text-lucky-text-subtle hover:border-lucky-border-strong'
                />
            </label>
        </form>
    )
}
