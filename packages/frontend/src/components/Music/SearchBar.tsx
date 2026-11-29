import { memo, useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Play, Search } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

interface SearchBarProps {
    onPlay: (query: string) => Promise<void>
    disabled?: boolean
    /** Prefilled from the header search (?q=), focused so Enter queues it. */
    initialQuery?: string
}

export default memo(function SearchBar({
    onPlay,
    disabled = false,
    initialQuery = '',
}: SearchBarProps) {
    const { t } = useTranslation()
    const [query, setQuery] = useState(initialQuery)
    const [isSearching, setIsSearching] = useState(false)

    const handlePlay = useCallback(async () => {
        if (!query.trim() || disabled) return
        setIsSearching(true)
        try {
            await onPlay(query.trim())
            toast.success(t('ui.music.trackAdded'))
            setQuery('')
        } catch {
            toast.error(t('ui.music.playFailed'))
        } finally {
            setIsSearching(false)
        }
    }, [query, onPlay, disabled])

    return (
        <Card className='p-4 sm:p-6'>
            <div className='flex items-center gap-2 mb-3 sm:mb-4'>
                <Search
                    className='h-5 w-5 text-primary shrink-0'
                    aria-hidden='true'
                />
                <h3 className='type-title text-lucky-text-primary'>
                    {t('ui.music.searchTitle')}
                </h3>
            </div>
            <p className='type-body-sm text-lucky-text-secondary mb-3 sm:mb-4'>
                {t('music.searchDescription')}
            </p>
            <form
                className='flex flex-col sm:flex-row gap-2'
                onSubmit={(e) => {
                    e.preventDefault()
                    handlePlay()
                }}
                role='search'
                aria-label={t('ui.music.searchFormLabel')}
            >
                <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t('ui.music.searchPlaceholder')}
                    className='flex-1 h-10 sm:h-9'
                    aria-label={t('ui.music.searchQueryLabel')}
                    autoComplete='off'
                    enterKeyHint='search'
                />
                <Button
                    type='submit'
                    disabled={disabled || !query.trim() || isSearching}
                    loading={isSearching}
                    className='h-10 sm:h-9 px-4 shrink-0'
                >
                    <Play className='h-4 w-4 mr-1.5' aria-hidden='true' />
                    {t('music.play')}
                </Button>
            </form>
        </Card>
    )
})
