import { Globe } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import FeatureCard from './FeatureCard'
import { useFeaturesStore } from '@/stores/featuresStore'
import type {
    FeatureToggleName,
    FeatureToggleState,
    GlobalFeatureToggleProvider,
} from '@/types'

interface GlobalTogglesSectionProps {
    toggles: FeatureToggleState
    provider: GlobalFeatureToggleProvider
    writable: boolean
    onToggle: (name: FeatureToggleName, enabled: boolean) => void
}

const providerLabelKeys: Record<GlobalFeatureToggleProvider, string> = {
    database: 'features.providerDatabase',
    environment: 'features.providerEnvironment',
}

export default function GlobalTogglesSection({
    toggles,
    provider,
    writable,
    onToggle,
}: GlobalTogglesSectionProps) {
    const { t } = useTranslation()
    const features = useFeaturesStore((state) => state.features)

    return (
        <div className='space-y-4'>
            <div className='flex items-center gap-2 mb-4'>
                <Globe
                    className='w-5 h-5 text-lucky-brand-text'
                    aria-hidden='true'
                />
                <h3 className='text-lg font-semibold text-white'>
                    {t('features.globalTogglesTitle')}
                </h3>
                <Badge className='bg-lucky-purple/20 text-lucky-brand-text text-xs'>
                    {t('features.adminOnly')}
                </Badge>
                <Badge className='bg-lucky-bg-tertiary text-lucky-text-secondary text-xs'>
                    {t(providerLabelKeys[provider])}
                </Badge>
            </div>
            <p className='text-sm text-lucky-text-secondary mb-4'>
                {writable
                    ? t('features.globalTogglesWritable')
                    : t('features.globalTogglesReadOnly')}
            </p>
            <div className='grid gap-4'>
                {features.map((feature) => (
                    <FeatureCard
                        key={feature.name}
                        feature={feature}
                        enabled={toggles[feature.name] ?? false}
                        onToggle={(enabled) => onToggle(feature.name, enabled)}
                        isGlobal
                        readOnly={!writable}
                    />
                ))}
            </div>
        </div>
    )
}
