import { reportError } from '@/lib/sentry'
import { useTranslation } from 'react-i18next'
import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import * as z from 'zod/v3'
import { Music2, Volume2, Repeat, Shuffle, Save } from 'lucide-react'
import Card from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { Switch } from '@/components/ui/switch'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { toast } from 'sonner'
import { api } from '@/services/api'
import { useGuildSelection } from '@/hooks/useGuildSelection'

// Same range as the backend (`defaultVolume` 1-200): a narrower form made a
// guild saved at 150 from Server Settings unsaveable here.
const MAX_VOLUME = 200

// Index = discord-player's QueueRepeatMode (0 off, 1 track, 2 queue); the
// form enum is built from it so the two cannot drift.
const REPEAT_MODES = ['off', 'track', 'queue'] as const

const musicConfigSchema = z.object({
    volume: z.number().min(1).max(MAX_VOLUME),
    autoplay: z.boolean(),
    repeatMode: z.enum(REPEAT_MODES),
    shuffle: z.boolean(),
})

type MusicConfigValues = z.infer<typeof musicConfigSchema>

// The API speaks GuildSettings column names; repeatMode is the
// REPEAT_MODES index. Sending form names made every save a 400/500 and
// autoplay never persisted (#2637).

function toApiSettings(values: MusicConfigValues) {
    return {
        defaultVolume: values.volume,
        autoPlayEnabled: values.autoplay,
        repeatMode: REPEAT_MODES.indexOf(values.repeatMode),
        shuffleEnabled: values.shuffle,
    }
}

function fromApiSettings(settings: Record<string, unknown>): MusicConfigValues {
    return {
        volume: Math.min(
            MAX_VOLUME,
            Math.max(1, (settings.defaultVolume as number) ?? 50),
        ),
        autoplay: (settings.autoPlayEnabled as boolean) ?? true,
        repeatMode: REPEAT_MODES[settings.repeatMode as number] ?? 'off',
        shuffle: (settings.shuffleEnabled as boolean) ?? false,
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
            volume: 50,
            autoplay: true,
            repeatMode: 'off',
            shuffle: false,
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
                toast.success(t('config.musicSaved'))
            }
        } catch (error) {
            if (isMounted.current) {
                toast.error(t('config.musicSaveFailed'))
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
                    {t('config.musicConfiguration')}
                </h2>
            </div>
            <p className='text-lucky-text-secondary mb-6'>
                {t('config.musicConfigurationDescription')}
            </p>

            <form onSubmit={form.handleSubmit(onSubmit)} className='space-y-6'>
                <div className='space-y-2'>
                    <div className='flex items-center justify-between'>
                        <Label
                            htmlFor='volume'
                            className='flex items-center gap-2'
                        >
                            <Volume2 className='h-4 w-4' aria-hidden='true' />
                            {t('config.volume')}
                        </Label>
                        <span
                            className='text-sm font-medium text-lucky-text-secondary'
                            aria-live='polite'
                        >
                            {form.watch('volume')}%
                        </span>
                    </div>
                    <Input
                        id='volume'
                        type='range'
                        min={1}
                        max={MAX_VOLUME}
                        step={1}
                        {...form.register('volume', { valueAsNumber: true })}
                        className='w-full'
                        aria-label={t('config.volumeLevel')}
                    />
                    <p className='text-xs text-lucky-text-secondary'>
                        {t('config.volumeHint')}
                    </p>
                </div>

                <div className='flex items-center justify-between rounded-lg border border-lucky-border bg-lucky-bg-tertiary p-4'>
                    <div className='space-y-0.5'>
                        <Label htmlFor='autoplay' className='text-base'>
                            {t('config.autoplay')}
                        </Label>
                        <p className='text-xs text-lucky-text-secondary'>
                            {t('config.autoplayHint')}
                        </p>
                    </div>
                    <Switch
                        id='autoplay'
                        checked={form.watch('autoplay')}
                        onCheckedChange={(checked: boolean) =>
                            form.setValue('autoplay', checked)
                        }
                        aria-label={t('config.toggleAutoplay')}
                    />
                </div>

                <div className='space-y-2'>
                    <Label
                        htmlFor='repeatMode'
                        className='flex items-center gap-2'
                    >
                        <Repeat className='h-4 w-4' aria-hidden='true' />
                        {t('config.repeatMode')}
                    </Label>
                    <Select
                        value={form.watch('repeatMode')}
                        onValueChange={(value: string) =>
                            form.setValue(
                                'repeatMode',
                                value as 'off' | 'track' | 'queue',
                            )
                        }
                    >
                        <SelectTrigger
                            id='repeatMode'
                            aria-label={t('config.selectRepeatMode')}
                        >
                            <SelectValue
                                placeholder={t('config.selectRepeatMode')}
                            />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value='off'>
                                {t('config.repeatOff')}
                            </SelectItem>
                            <SelectItem value='track'>
                                {t('config.repeatTrack')}
                            </SelectItem>
                            <SelectItem value='queue'>
                                {t('config.repeatQueue')}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                    <p className='text-xs text-lucky-text-secondary'>
                        {t('config.repeatModeHint')}
                    </p>
                </div>

                <div className='flex items-center justify-between rounded-lg border border-lucky-border bg-lucky-bg-tertiary p-4'>
                    <div className='space-y-0.5'>
                        <Label
                            htmlFor='shuffle'
                            className='text-base flex items-center gap-2'
                        >
                            <Shuffle className='h-4 w-4' aria-hidden='true' />
                            {t('config.shuffle')}
                        </Label>
                        <p className='text-xs text-lucky-text-secondary'>
                            {t('config.shuffleHint')}
                        </p>
                    </div>
                    <Switch
                        id='shuffle'
                        checked={form.watch('shuffle')}
                        onCheckedChange={(checked: boolean) =>
                            form.setValue('shuffle', checked)
                        }
                        aria-label={t('config.toggleShuffle')}
                    />
                </div>

                <Button
                    type='submit'
                    disabled={isLoading}
                    loading={isLoading}
                    className='w-full'
                >
                    <Save className='mr-2 h-4 w-4' aria-hidden='true' />
                    {t('config.saveConfiguration')}
                </Button>
            </form>
        </Card>
    )
}
