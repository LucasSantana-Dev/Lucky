import { memo, useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { RefreshCw } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import type { Feature } from '@/types'
import { cn } from '@/lib/utils'

interface FeatureCardProps {
    feature: Feature
    enabled: boolean
    onToggle: (enabled: boolean) => void
    readOnly?: boolean
    /** The panel saved a value for this flag (it no longer follows the default). */
    changedInPanel?: boolean
}

const formatFeatureName = (name: string): string => {
    return name
        .split('_')
        .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
        .join(' ')
}

function FeatureCard({
    feature,
    enabled,
    onToggle,
    readOnly = false,
    changedInPanel = false,
}: FeatureCardProps) {
    const { t } = useTranslation()
    const [isUpdating, setIsUpdating] = useState(false)
    const featureName = t(`ui.features.flags.${feature.name}.name`, {
        defaultValue: formatFeatureName(feature.name),
    })
    const description = t(`ui.features.flags.${feature.name}.description`, {
        defaultValue: feature.description,
    })
    const showDefault =
        changedInPanel &&
        feature.defaultEnabled !== undefined &&
        feature.defaultEnabled !== enabled

    const handleToggle = useCallback(
        async (checked: boolean) => {
            if (readOnly) {
                return
            }
            setIsUpdating(true)
            try {
                await onToggle(checked)
                toast.success(
                    t(
                        checked
                            ? 'ui.features.toastOn'
                            : 'ui.features.toastOff',
                        { name: featureName },
                    ),
                )
            } catch {
                toast.error(t('ui.features.toastFailed', { name: featureName }))
            } finally {
                setIsUpdating(false)
            }
        },
        [featureName, onToggle, readOnly, t],
    )

    return (
        <article
            className='bg-lucky-bg-secondary rounded-xl p-4 border border-lucky-border'
            data-testid={`flag-${feature.name}`}
        >
            <div className='flex items-start justify-between gap-4'>
                <div className='min-w-0 flex-1 space-y-1'>
                    <h4 className='font-semibold text-lucky-text-primary'>
                        {featureName}
                    </h4>
                    <p className='text-sm text-lucky-text-secondary'>
                        {description}
                    </p>
                    {(changedInPanel || feature.appliesOn === 'restart') && (
                        <div className='flex flex-wrap gap-2 pt-1'>
                            {changedInPanel && (
                                <Badge className='bg-lucky-purple/20 text-lucky-brand-text text-xs'>
                                    {showDefault
                                        ? t('ui.features.changedFromDefault', {
                                              state: t(
                                                  feature.defaultEnabled
                                                      ? 'ui.features.on'
                                                      : 'ui.features.off',
                                              ),
                                          })
                                        : t('ui.features.changedInPanel')}
                                </Badge>
                            )}
                            {feature.appliesOn === 'restart' && (
                                <Badge
                                    className='bg-lucky-bg-tertiary text-lucky-text-secondary text-xs gap-1'
                                    title={t(
                                        'ui.features.appliesOnRestartHint',
                                    )}
                                >
                                    <RefreshCw
                                        className='h-3 w-3'
                                        aria-hidden='true'
                                    />
                                    {t('ui.features.appliesOnRestart')}
                                </Badge>
                            )}
                        </div>
                    )}
                </div>
                <div className='flex items-center gap-3'>
                    <span
                        className={cn(
                            'text-sm',
                            enabled
                                ? 'text-lucky-success'
                                : 'text-lucky-text-tertiary',
                        )}
                        aria-live='polite'
                    >
                        {enabled ? t('ui.features.on') : t('ui.features.off')}
                    </span>
                    <Switch
                        checked={enabled}
                        onCheckedChange={handleToggle}
                        disabled={isUpdating || readOnly}
                        aria-label={t('ui.features.toggleAria', {
                            name: featureName,
                        })}
                    />
                </div>
            </div>
        </article>
    )
}

export default memo(FeatureCard)
