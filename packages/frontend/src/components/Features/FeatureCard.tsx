import { memo, useState, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import type { Feature } from '@/types'
import { cn } from '@/lib/utils'

interface FeatureCardProps {
    feature: Feature
    enabled: boolean
    onToggle: (enabled: boolean) => void
    isGlobal?: boolean
    readOnly?: boolean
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
    isGlobal = false,
    readOnly = false,
}: FeatureCardProps) {
    const { t } = useTranslation()
    const [isUpdating, setIsUpdating] = useState(false)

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
                            ? 'features.enabledToast'
                            : 'features.disabledToast',
                        { name: formatFeatureName(feature.name) },
                    ),
                )
            } catch {
                toast.error(
                    t('features.updateFailed', {
                        name: formatFeatureName(feature.name),
                    }),
                )
            } finally {
                setIsUpdating(false)
            }
        },
        [feature.name, onToggle, readOnly, t],
    )

    const featureName = formatFeatureName(feature.name)

    return (
        <article className='bg-lucky-bg-secondary rounded-xl p-5 border border-lucky-border'>
            <div className='flex items-start justify-between gap-4'>
                <div className='min-w-0 flex-1'>
                    <div className='flex flex-wrap items-center gap-2 mb-1'>
                        <h3 className='font-semibold text-white'>
                            {featureName}
                        </h3>
                        <Badge
                            className={cn(
                                'text-xs',
                                isGlobal && !readOnly
                                    ? 'bg-lucky-purple/20 text-lucky-brand-text'
                                    : isGlobal
                                      ? 'bg-lucky-bg-tertiary text-lucky-text-secondary'
                                      : 'bg-lucky-blue/20 text-lucky-brand-text',
                            )}
                            aria-label={
                                isGlobal
                                    ? t('features.globalFeature')
                                    : t('features.perServerFeature')
                            }
                        >
                            {readOnly
                                ? t('features.managed')
                                : isGlobal
                                  ? t('features.global')
                                  : t('features.perServer')}
                        </Badge>
                    </div>
                    <p className='text-sm text-lucky-text-secondary'>
                        {feature.description}
                    </p>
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
                        {enabled
                            ? t('features.enabled')
                            : t('features.disabled')}
                    </span>
                    <Switch
                        checked={enabled}
                        onCheckedChange={handleToggle}
                        disabled={isUpdating || readOnly}
                        aria-label={t('features.toggle', { name: featureName })}
                    />
                </div>
            </div>
        </article>
    )
}

export default memo(FeatureCard)
