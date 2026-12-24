import { useState, FormEvent } from 'react'
import { MicVocal, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useGuildSelection } from '@/hooks/useGuildSelection'
import { api } from '@/services/api'
import { ApiError } from '@/services/ApiError'
import SectionHeader from '@/components/ui/SectionHeader'
import EmptyState from '@/components/ui/EmptyState'

interface LyricsResult {
    lyrics: string
    title: string
    artist: string
}

export default function LyricsPage() {
    const { t } = useTranslation('lyrics')
    const { t: tCommon } = useTranslation()
    const { selectedGuild } = useGuildSelection()
    const [title, setTitle] = useState('')
    const [artist, setArtist] = useState('')
    const [result, setResult] = useState<LyricsResult | null>(null)
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [hasSearched, setHasSearched] = useState(false)

    const handleSearch = async (e: FormEvent) => {
        e.preventDefault()
        if (!title.trim()) return

        setIsLoading(true)
        setError(null)
        setResult(null)
        setHasSearched(true)

        try {
            const response = await api.lyrics.search(
                title.trim(),
                artist.trim() || undefined,
            )
            // Only a body with lyrics is a result; anything else is a miss
            setResult(response.data?.lyrics ? response.data : null)
        } catch (err: unknown) {
            if (err instanceof ApiError && err.isNotFound) return
            setError(t('failedToFetchLyrics'))
        } finally {
            setIsLoading(false)
        }
    }

    if (!selectedGuild) {
        return (
            <EmptyState
                headingLevel='h1'
                icon={<MicVocal className='h-10 w-10' aria-hidden='true' />}
                title={t('noServerSelected')}
                description={t('selectServerToSearch')}
            />
        )
    }

    return (
        <div className='space-y-6 px-1 sm:px-0'>
            <SectionHeader
                eyebrow={tCommon('sidebar.sections.media')}
                title={t('lyricsSearch')}
                description={tCommon('layout.routes.lyrics.subtitle')}
            />

            <form
                onSubmit={handleSearch}
                className='surface-panel p-4 rounded-lg border border-lucky-border space-y-3'
            >
                <div className='space-y-1.5'>
                    <label
                        htmlFor='title'
                        className='type-meta text-lucky-text-tertiary uppercase tracking-wide font-semibold'
                    >
                        {t('songTitle')}{' '}
                        <span className='text-lucky-brand-text'>
                            {t('required')}
                        </span>
                    </label>
                    <input
                        id='title'
                        type='text'
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={t('enterSongTitle')}
                        className='w-full px-3 py-2 rounded-lg bg-lucky-bg-active border border-lucky-border text-white placeholder:text-lucky-text-tertiary focus:outline-none focus:ring-2 focus:ring-lucky-focus transition-all'
                        required
                    />
                </div>

                <div className='space-y-1.5'>
                    <label
                        htmlFor='artist'
                        className='type-meta text-lucky-text-tertiary uppercase tracking-wide font-semibold'
                    >
                        {t('artist')}
                    </label>
                    <input
                        id='artist'
                        type='text'
                        value={artist}
                        onChange={(e) => setArtist(e.target.value)}
                        placeholder={t('enterArtistName')}
                        className='w-full px-3 py-2 rounded-lg bg-lucky-bg-active border border-lucky-border text-white placeholder:text-lucky-text-tertiary focus:outline-none focus:ring-2 focus:ring-lucky-focus transition-all'
                    />
                </div>

                <button
                    type='submit'
                    disabled={isLoading || !title.trim()}
                    className='w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-lucky-brand-strong hover:bg-lucky-brand-deep disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium transition-colors'
                >
                    <Search className='w-4 h-4' />
                    {isLoading ? t('searching') : t('search')}
                </button>
            </form>

            {error && (
                <div className='p-3 rounded-lg bg-lucky-error/10 text-lucky-error-text text-sm'>
                    {error}
                </div>
            )}

            {isLoading && (
                <div className='space-y-3'>
                    {[...Array(3)].map((_, i) => (
                        <div
                            key={i}
                            className='h-16 rounded-lg bg-lucky-bg-tertiary animate-pulse'
                        />
                    ))}
                </div>
            )}

            {!isLoading && !result && !error && (
                <EmptyState
                    bare
                    icon={<MicVocal className='h-10 w-10' aria-hidden='true' />}
                    title={
                        hasSearched ? t('noLyricsFound') : t('findLyricsTitle')
                    }
                    description={
                        hasSearched
                            ? t('noLyricsFoundDescription')
                            : t('searchForLyrics')
                    }
                />
            )}

            {result && !isLoading && (
                <div className='surface-panel overflow-hidden rounded-lg border border-lucky-border'>
                    <div className='border-b border-lucky-border p-4'>
                        <h2 className='type-body-sm font-bold text-lucky-text-primary'>
                            {result.title}
                        </h2>
                        <p className='type-body-sm text-lucky-text-secondary'>
                            {result.artist}
                        </p>
                    </div>
                    <p className='type-body max-w-prose whitespace-pre-line p-4 leading-relaxed text-lucky-text-primary'>
                        {result.lyrics}
                    </p>
                </div>
            )}
        </div>
    )
}
