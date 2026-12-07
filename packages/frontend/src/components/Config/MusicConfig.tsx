import { useTranslation } from 'react-i18next'
import { reportError } from '@/lib/sentry'
import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod/v3'
import { Music2, Save } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { toast } from 'sonner'
import { api } from '@/services/api'
import { useGuildSelection } from '@/hooks/useGuildSelection'

const musicConfigSchema = z.object({
    autoplay: z.boolean(),
})

type MusicConfigValues = z.infer<typeof musicConfigSchema>

// The API speaks GuildSettings column names. Sending form names made every
// save a 400/500 and autoplay never persisted (#2637). Default volume, repeat
// and shuffle used to live here too, but the bot never read them, so they were
// dropped with their columns.

function toApiSettings(values: MusicConfigValues) {
    return {
        autoPlayEnabled: values.autoplay,
    }
}

function fromApiSettings(settings: Record<string, unknown>): MusicConfigValues {
    return {
        autoplay: (settings.autoPlayEnabled as boolean) ?? true,
    }
}

interface MusicConfigProps {
    guildId: string
}

export default function MusicConfig({ guildId }: MusicConfigProps) {
    const { t } = useTranslation()
    const [isLoading, setIsLoading] = useState(false)
    const { selectedGuild } = useGuildSelection()
    const isMounted = useRef(true)
    // Guards against a slow response for a previously selected guild
    // overwriting the current guild's form.
    const currentGuildId = useRef(guildId)
    currentGuildId.current = guildId

    const form = useForm<MusicConfigValues>({
        resolver: zodResolver(musicConfigSchema),
        defaultValues: {
            autoplay: true,
        },
    })

    useEffect(() => {
        return () => {
            isMounted.current = false
        }
    }, [])

    useEffect(() => {
        if (guildId) loadSettings()
    }, [guildId])

    const loadSettings = async () => {
        const requestedGuildId = guildId
        const isStale = () =>
            !isMounted.current || currentGuildId.current !== requestedGuildId
        try {
            const response = await api.modules.getSettings(
                requestedGuildId,
                'music',
            )
            if (!isStale() && response.data.settings) {
                form.reset(fromApiSettings(response.data.settings))
            }
        } catch (error) {
            if (isStale()) return
            reportError('Failed to load music settings:', error, {
                component: 'MusicConfig',
                action: 'load',
            })
        }
    }

    const onSubmit = async (data: MusicConfigValues) => {
        if (!selectedGuild) return
        setIsLoading(true)
        try {
            await api.modules.updateSettings(
                guildId,
                'music',
                toApiSettings(data),
            )
            if (isMounted.current) {
                toast.success(t('ui.musicConfig.saved'))
            }
        } catch (error) {
            if (isMounted.current) {
                toast.error(t('ui.musicConfig.saveFailed'))
            }
            reportError('Error saving music config:', error, {
                component: 'MusicConfig',
                action: 'save',
            })
        } finally {
            if (isMounted.current) {
                setIsLoading(false)
            }
        }
    }

    return (
        <Card className='p-6'>
            <div className='flex items-center gap-2 mb-4'>
                <Music2 className='h-5 w-5 text-primary' aria-hidden='true' />
                <h2 className='text-xl font-bold text-white'>
                    {t('ui.musicConfig.title')}
                </h2>
            </div>
            <p className='text-lucky-text-secondary mb-6'>
                {t('ui.musicConfig.description')}
            </p>

            <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
                <div className='flex items-center justify-between rounded-lg border border-lucky-border bg-lucky-bg-tertiary p-4'>
                    <div className='space-y-0.5'>
                        <Label htmlFor='autoplay' className='text-base'>
                            {t('ui.musicConfig.autoplay')}
                        </Label>
                        <p className='text-xs text-lucky-text-secondary'>
                            {t('ui.musicConfig.autoplayHint')}
                        </p>
                    </div>
                    <Switch
                        id='autoplay'
                        checked={form.watch('autoplay')}
                        onCheckedChange={(checked: boolean) =>
                            form.setValue('autoplay', checked)
                        }
                        aria-label={t('ui.musicConfig.autoplayToggle')}
                    />
                </div>

                <Button
                    type='submit'
                    disabled={isLoading}
                    loading={isLoading}
                    className='w-full'
                >
                    <Save className='mr-2 h-4 w-4' aria-hidden='true' />
                    {t('ui.musicConfig.save')}
                </Button>
            </form>
        </Card>
    )
}
