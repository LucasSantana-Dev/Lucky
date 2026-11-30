import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/services/api'
import { ApiError } from '@/services/ApiError'
import { Switch } from '@/components/ui/switch'
import Button from '@/components/ui/Button'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import type { GuildChannelOption } from '@/types'

/** The reason the bot gave for refusing a recap channel, if any. */
function channelReason(error: unknown): string | null {
    if (!(error instanceof ApiError) || error.status !== 400) return null
    const details = error.details as { reason?: unknown } | undefined
    return typeof details?.reason === 'string' ? details.reason : null
}

function useFailureToast() {
    const { t } = useTranslation()
    return (error: unknown) => {
        const reason = channelReason(error)
        if (reason === 'missing_permissions') {
            toast.error(t('serverWeek.controls.recapNoPermission'))
        } else if (reason) {
            toast.error(t('serverWeek.controls.recapBadChannel'))
        } else if (error instanceof ApiError && error.status === 403) {
            toast.error(t('serverWeek.controls.noAccess'))
        } else if (error instanceof ApiError && error.status === 503) {
            toast.error(t('serverWeek.controls.botAway'))
        } else {
            toast.error(t('serverWeek.controls.failed'))
        }
    }
}

/**
 * The 24/7 switch. The bot saves it and applies it to the queue playing
 * right now, so it never waits for the next queue.
 */
export function StayConnectedSwitch({
    guildId,
    enabled,
    onChange,
}: {
    guildId: string
    enabled: boolean
    onChange: (enabled: boolean, playing: boolean) => void
}) {
    const { t } = useTranslation()
    const [saving, setSaving] = useState(false)
    const fail = useFailureToast()

    const toggle = async (next: boolean) => {
        setSaving(true)
        try {
            const res = await api.recap.setStayConnected(guildId, next)
            onChange(res.data.stayConnected, res.data.playing)
            toast.success(
                next
                    ? t('serverWeek.controls.stayTurnedOn')
                    : t('serverWeek.controls.stayTurnedOff'),
            )
        } catch (error) {
            fail(error)
        } finally {
            setSaving(false)
        }
    }

    return (
        <Switch
            checked={enabled}
            disabled={saving}
            onCheckedChange={toggle}
            aria-label={t('serverWeek.controls.stayToggle')}
        />
    )
}

/**
 * Where the weekly recap posts, and the button that turns it on or off.
 * Picking another channel while it is on moves it at once; while it is off,
 * the pick waits for the button.
 */
export function RecapChannelControl({
    guildId,
    channelId,
    channels,
    onChange,
}: {
    guildId: string
    channelId: string | null
    channels: GuildChannelOption[]
    onChange: () => void
}) {
    const { t } = useTranslation()
    const [picked, setPicked] = useState<string | undefined>(
        channelId ?? undefined,
    )
    const [saving, setSaving] = useState(false)
    const fail = useFailureToast()
    const on = Boolean(channelId)

    const run = async (action: () => Promise<unknown>, done: string) => {
        setSaving(true)
        try {
            await action()
            toast.success(done)
            onChange()
        } catch (error) {
            fail(error)
            setPicked(channelId ?? undefined)
        } finally {
            setSaving(false)
        }
    }

    const pick = (value: string) => {
        setPicked(value)
        if (on && value !== channelId) {
            void run(
                () => api.recap.setChannel(guildId, value),
                t('serverWeek.controls.recapMoved'),
            )
        }
    }

    return (
        <div className='flex flex-col gap-2 sm:flex-row sm:items-center'>
            <Select value={picked} onValueChange={pick} disabled={saving}>
                <SelectTrigger
                    aria-label={t('serverWeek.controls.recapChannel')}
                    className='min-h-[44px] border-lucky-border bg-lucky-bg-tertiary text-lucky-text-primary sm:max-w-xs'
                >
                    <SelectValue
                        placeholder={t('serverWeek.controls.recapPick')}
                    />
                </SelectTrigger>
                <SelectContent className='border-lucky-border bg-lucky-bg-secondary'>
                    {channels.map((ch) => (
                        <SelectItem key={ch.id} value={ch.id}>
                            #{ch.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
            {on ? (
                <Button
                    variant='secondary'
                    className='min-h-[44px]'
                    loading={saving}
                    onClick={() =>
                        run(
                            () => api.recap.disable(guildId),
                            t('serverWeek.controls.recapTurnedOff'),
                        )
                    }
                >
                    {t('serverWeek.controls.recapTurnOff')}
                </Button>
            ) : (
                <Button
                    className='min-h-[44px]'
                    loading={saving}
                    disabled={!picked}
                    onClick={() =>
                        picked &&
                        run(
                            () => api.recap.setChannel(guildId, picked),
                            t('serverWeek.controls.recapTurnedOn'),
                        )
                    }
                >
                    {t('serverWeek.controls.recapTurnOn')}
                </Button>
            )}
        </div>
    )
}
