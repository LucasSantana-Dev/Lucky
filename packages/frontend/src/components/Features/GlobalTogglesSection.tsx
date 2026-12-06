import { useTranslation } from 'react-i18next'
import FeatureCard from './FeatureCard'
import { groupFeaturesByCategory } from './featureCategories'
import { useFeaturesStore } from '@/stores/featuresStore'
import type {
    FeatureToggleName,
    FeatureToggleState,
    GlobalFeatureToggleProvider,
} from '@/types'

interface GlobalTogglesSectionProps {
    toggles: FeatureToggleState
    /** Per flag: `database` when the panel saved a value for it. */
    sources?: Partial<Record<FeatureToggleName, GlobalFeatureToggleProvider>>
    /** The provider accepts changes (database, not environment). */
    writable: boolean
    /** The viewer may change them; read-only admin roles may not. */
    canEdit?: boolean
    onToggle: (name: FeatureToggleName, enabled: boolean) => void
}

export default function GlobalTogglesSection({
    toggles,
    sources = {},
    writable,
    canEdit = true,
    onToggle,
}: Readonly<GlobalTogglesSectionProps>) {
    const { t } = useTranslation()
    const features = useFeaturesStore((state) => state.features)
    const groups = groupFeaturesByCategory(features)
    const isOn = (name: FeatureToggleName) => toggles[name] ?? false
    const onCount = features.filter((feature) => isOn(feature.name)).length
    const changedCount = features.filter(
        (feature) => sources[feature.name] === 'database',
    ).length

    return (
        <div className='space-y-6'>
            <div className='space-y-1'>
                {/* A viewer without edit rights gets the page's own read-only
                    note, not a claim that the toggles are managed elsewhere. */}
                {(canEdit || !writable) && (
                    <p className='type-body-sm text-lucky-text-secondary'>
                        {writable
                            ? t('ui.features.writableNote')
                            : t('ui.features.externalNote')}
                    </p>
                )}
                {features.length > 0 && (
                    <p
                        className='type-body-sm text-lucky-text-tertiary'
                        data-testid='flags-summary'
                    >
                        {t('ui.features.summary', {
                            on: onCount,
                            total: features.length,
                        })}
                        {changedCount > 0 &&
                            ` · ${t('ui.features.summaryChanged', {
                                count: changedCount,
                            })}`}
                    </p>
                )}
            </div>
            {groups.map(({ category, features: group }) => {
                const headingId = `flags-category-${category}`
                const groupOn = group.filter((feature) =>
                    isOn(feature.name),
                ).length
                return (
                    <section
                        key={category}
                        aria-labelledby={headingId}
                        data-testid={`flags-category-${category}`}
                        className='space-y-3'
                    >
                        <header className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-lucky-border pb-2'>
                            <div className='min-w-0'>
                                <h3
                                    id={headingId}
                                    className='text-base font-semibold text-lucky-text-primary'
                                >
                                    {t(
                                        `ui.features.categories.${category}.title`,
                                    )}
                                </h3>
                                <p className='type-body-sm text-lucky-text-secondary'>
                                    {t(
                                        `ui.features.categories.${category}.description`,
                                    )}
                                </p>
                            </div>
                            <span className='type-body-sm text-lucky-text-tertiary'>
                                {t('ui.features.summary', {
                                    on: groupOn,
                                    total: group.length,
                                })}
                            </span>
                        </header>
                        <div className='grid gap-3 xl:grid-cols-2'>
                            {group.map((feature) => (
                                <FeatureCard
                                    key={feature.name}
                                    feature={feature}
                                    enabled={isOn(feature.name)}
                                    changedInPanel={
                                        sources[feature.name] === 'database'
                                    }
                                    onToggle={(enabled) =>
                                        onToggle(feature.name, enabled)
                                    }
                                    readOnly={!writable || !canEdit}
                                />
                            ))}
                        </div>
                    </section>
                )
            })}
        </div>
    )
}
