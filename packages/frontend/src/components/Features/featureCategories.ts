import type { Feature, FeatureCategory } from '@/types'

/** Order the categories appear in on the flags and modules pages. */
export const FEATURE_CATEGORY_ORDER: readonly FeatureCategory[] = [
    'music',
    'integrations',
    'moderation',
    'community',
]

export type FeatureCategoryKey = FeatureCategory | 'other'

export type FeatureGroup = {
    category: FeatureCategoryKey
    features: Feature[]
}

/**
 * Features grouped by category in a fixed order, keeping the catalog order
 * inside each group. A flag with no known category (an older backend) goes
 * to a last "other" group instead of disappearing.
 */
export function groupFeaturesByCategory(features: Feature[]): FeatureGroup[] {
    const known = new Set<string>(FEATURE_CATEGORY_ORDER)
    const groups: FeatureGroup[] = FEATURE_CATEGORY_ORDER.map((category) => ({
        category,
        features: features.filter((feature) => feature.category === category),
    }))
    groups.push({
        category: 'other',
        features: features.filter(
            (feature) => !feature.category || !known.has(feature.category),
        ),
    })
    return groups.filter((group) => group.features.length > 0)
}
