import { memo, useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Import } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'

interface ImportPlaylistProps {
    onImport: (url: string) => Promise<void>
    disabled?: boolean
}

export default memo(function ImportPlaylist({
    onImport,
    disabled = false,
}: ImportPlaylistProps) {
    const { t } = useTranslation()
    const [url, setUrl] = useState('')
    const [isImporting, setIsImporting] = useState(false)

    const handleImport = useCallback(async () => {
        if (!url.trim() || disabled) return
        setIsImporting(true)
        try {
            await onImport(url.trim())
            toast.success(t('music.playlistImported'))
            setUrl('')
        } catch {
            toast.error(t('music.playlistImportFailed'))
        } finally {
            setIsImporting(false)
        }
    }, [url, onImport, disabled, t])

    return (
        <Card className='p-4 sm:p-6'>
            <div className='flex items-center gap-2 mb-3 sm:mb-4'>
                <Import
                    className='h-5 w-5 text-primary shrink-0'
                    aria-hidden='true'
                />
                <h3 className='type-title text-lucky-text-primary'>
                    {t('music.importPlaylist')}
                </h3>
            </div>
            <p className='type-body-sm text-lucky-text-secondary mb-3 sm:mb-4'>
                {t('music.importDescription')}
            </p>
            <form
                className='flex flex-col sm:flex-row gap-2'
                onSubmit={(e) => {
                    e.preventDefault()
                    handleImport()
                }}
                aria-label={t('music.importPlaylistLabel')}
            >
                <Input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder={t('music.pastePlaylistUrl')}
                    className='flex-1 h-10 sm:h-9'
                    aria-label={t('music.playlistUrl')}
                    autoComplete='off'
                    enterKeyHint='go'
                    inputMode='url'
                />
                <Button
                    type='submit'
                    disabled={disabled || !url.trim() || isImporting}
                    loading={isImporting}
                    className='h-10 sm:h-9 px-4 shrink-0'
                >
                    <Import className='h-4 w-4 mr-1.5' aria-hidden='true' />
                    {t('music.import')}
                </Button>
            </form>
        </Card>
    )
})
