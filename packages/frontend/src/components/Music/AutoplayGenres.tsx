import { reportError } from '@/lib/sentry'
import { useState, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Music2, Plus, X, AlertCircle } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { api } from '@/services/api'
import { titleCaseWords } from '@/lib/utils'

interface AutoplayGenresProps {
    guildId: string
}

const SUGGESTED_GENRES = [
    'rock',
    'pop',
    'hip-hop',
    'electronic',
    'indie',
    'jazz',
    'classical',
    'metal',
    'r&b',
    'alternative',
]

const MAX_GENRES = 5

export default function AutoplayGenres({ guildId }: AutoplayGenresProps) {
    const { t } = useTranslation()
    const [genres, setGenres] = useState<string[]>([])
    const [newGenre, setNewGenre] = useState('')
    const [isLoading, setIsLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const suggestedGenres = useMemo(
        () => SUGGESTED_GENRES.filter((g) => !genres.includes(g)),
        [genres],
    )

    useEffect(() => {
        if (guildId) loadGenres()
    }, [guildId])

    const loadGenres = async () => {
        try {
            setError(null)
            const response = await api.guilds.getAutoplayGenres(guildId)
            setGenres(response.data.genres || [])
        } catch (err) {
            reportError('Failed to load genres:', err, {
                component: 'AutoplayGenres',
                action: 'loadGenres',
            })
            setError(t('music.genresLoadFailed'))
        }
    }

    const addGenre = async () => {
        const trimmedGenre = newGenre.toLowerCase().trim()

        if (!trimmedGenre) {
            toast.error(t('music.genreNameRequired'))
            return
        }

        if (genres.includes(trimmedGenre)) {
            toast.error(t('music.genreAlreadyAdded'))
            return
        }

        if (genres.length >= MAX_GENRES) {
            toast.error(t('music.genresMax', { max: MAX_GENRES }))
            return
        }

        const updatedGenres = [...genres, trimmedGenre]
        await updateGenres(updatedGenres)
        setNewGenre('')
    }

    const removeGenre = async (genreToRemove: string) => {
        const updatedGenres = genres.filter((g) => g !== genreToRemove)
        await updateGenres(updatedGenres)
    }

    const updateGenres = async (updatedGenres: string[]) => {
        setIsLoading(true)
        try {
            setError(null)
            await api.guilds.updateAutoplayGenres(guildId, updatedGenres)
            setGenres(updatedGenres)
            toast.success(t('music.genresUpdated'))
        } catch (err) {
            reportError('Failed to update genres:', err, {
                component: 'AutoplayGenres',
                action: 'updateGenres',
            })
            setError(t('music.genresUpdateFailed'))
            toast.error(t('music.genresUpdateFailed'))
        } finally {
            setIsLoading(false)
        }
    }

    return (
        <Card className='p-6'>
            <div className='flex items-center gap-2 mb-4'>
                <Music2 className='h-5 w-5 text-primary' aria-hidden='true' />
                <h3 className='text-lg font-bold text-white'>
                    {t('music.genrePreferencesTitle')}
                </h3>
            </div>
            <p className='text-lucky-text-secondary mb-6'>
                {t('music.genrePreferencesDescription')}
            </p>

            {error && (
                <div className='mb-4 flex items-center gap-2 text-yellow-500 text-sm'>
                    <AlertCircle className='h-4 w-4' />
                    {error}
                </div>
            )}

            {}
            {genres.length > 0 && (
                <div className='mb-6'>
                    <Label className='text-sm font-medium text-lucky-text-primary'>
                        {t('music.selectedGenres', {
                            current: genres.length,
                            max: MAX_GENRES,
                        })}
                    </Label>
                    <div className='flex flex-wrap gap-2 mt-3'>
                        {genres.map((genre) => (
                            <button
                                key={genre}
                                onClick={() => removeGenre(genre)}
                                disabled={isLoading}
                                className='flex items-center gap-2 px-3 py-1 bg-primary/20 rounded-full text-primary hover:bg-primary/30 transition-colors disabled:opacity-50'
                                aria-label={t('music.removeGenre', {
                                    genre: titleCaseWords(genre),
                                })}
                            >
                                <span>{titleCaseWords(genre)}</span>
                                <X className='h-4 w-4' />
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {}
            <div className='space-y-3'>
                <Label className='text-sm font-medium text-lucky-text-primary'>
                    {t('music.addGenre')}
                </Label>
                <div className='flex gap-2'>
                    <Input
                        type='text'
                        placeholder={t('music.genrePlaceholder')}
                        value={newGenre}
                        onChange={(e) => setNewGenre(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                addGenre()
                            }
                        }}
                        disabled={isLoading || genres.length >= MAX_GENRES}
                        maxLength={30}
                    />
                    <Button
                        onClick={addGenre}
                        disabled={
                            isLoading ||
                            !newGenre.trim() ||
                            genres.length >= MAX_GENRES
                        }
                        className='whitespace-nowrap'
                    >
                        <Plus className='h-4 w-4' />
                        {t('music.add')}
                    </Button>
                </div>
            </div>

            {}
            {genres.length < MAX_GENRES && (
                <div className='mt-6 pt-6 border-t border-lucky-border'>
                    <Label className='text-sm font-medium text-lucky-text-primary'>
                        {t('music.suggestedGenres')}
                    </Label>
                    <div className='flex flex-wrap gap-2 mt-3'>
                        {suggestedGenres.map((genre) => (
                            <button
                                key={genre}
                                onClick={() => {
                                    setNewGenre(genre)
                                }}
                                disabled={isLoading}
                                className='px-3 py-1 bg-lucky-border rounded-full text-lucky-text-secondary hover:bg-lucky-border/80 transition-colors disabled:opacity-50'
                            >
                                {titleCaseWords(genre)}
                            </button>
                        ))}
                    </div>
                </div>
            )}
        </Card>
    )
}
