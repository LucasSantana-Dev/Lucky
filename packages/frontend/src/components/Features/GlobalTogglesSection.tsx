import { useTranslation } from 'react-i18next'
import { Globe } from 'lucide-react'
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
    /** The provider accepts changes (database, not environment). */
    writable: boolean
    /** The viewer may change them; read-only admin roles may not. */
    canEdit?: boolean
    onToggle: (name: FeatureToggleName, enabled: boolean) => void
}

const providerLabel: Record<GlobalFeatureToggleProvider, string> = {
    database: 'Database',
    environment: 'Environment',
}

export default function GlobalTogglesSection({
    toggles,
    provider,
    writable,
    canEdit = true,
    onToggle,
}: Readonly<GlobalTogglesSectionProps>) {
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
                    {t('ui.features.globalToggles')}
                </h3>
                <Badge className='bg-lucky-purple/20 text-lucky-brand-text text-xs'>
                    {t('ui.features.adminOnly')}
                </Badge>
                <Badge className='bg-lucky-bg-tertiary text-lucky-text-secondary text-xs'>
                    {providerLabel[provider]}
                </Badge>
            </div>
            {/* A viewer without edit rights gets the page's own read-only
                note, not a claim that the toggles are managed elsewhere. */}
            {(canEdit || !writable) && (
                <p className='text-sm text-lucky-text-secondary mb-4'>
                    {writable
                        ? 'Toggle features on or off globally. Changes take effect immediately for all servers.'
                        : 'These toggles are managed externally and cannot be changed here.'}
                </p>
            )}
            <div className='grid gap-4'>
                {features.map((feature) => (
                    <FeatureCard
                        key={feature.name}
                        feature={feature}
                        enabled={toggles[feature.name] ?? false}
                        onToggle={(enabled) => onToggle(feature.name, enabled)}
                        isGlobal
                        readOnly={!writable || !canEdit}
                    />
                ))}
            </div>
        </div>
    )
}
