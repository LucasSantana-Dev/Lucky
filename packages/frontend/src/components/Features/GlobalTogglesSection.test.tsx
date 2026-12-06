import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GlobalTogglesSection from './GlobalTogglesSection'
import { useFeaturesStore } from '@/stores/featuresStore'
import type { Feature, FeatureToggleName, FeatureToggleState } from '@/types'

vi.mock('@/stores/featuresStore')
vi.mock('@/components/Features/FeatureCard', () => ({
    default: ({
        feature,
        enabled,
        onToggle,
        readOnly,
        changedInPanel,
    }: {
        feature: { name: string }
        enabled: boolean
        onToggle: (v: boolean) => void
        readOnly: boolean
        changedInPanel: boolean
    }) => (
        <div
            data-testid={`feature-card-${feature.name}`}
            data-enabled={String(enabled)}
            data-readonly={String(readOnly)}
            data-changed={String(changedInPanel)}
            onClick={() => onToggle(!enabled)}
        >
            {feature.name}
        </div>
    ),
}))

function mockStore(features: Feature[] = []) {
    const state = { features }
    vi.mocked(useFeaturesStore).mockImplementation((selector?: unknown) =>
        typeof selector === 'function' ? selector(state) : state,
    )
}

const feature = (name: string, category?: Feature['category']): Feature => ({
    name: name as FeatureToggleName,
    description: name,
    category,
})

const toggles = (map: Record<string, boolean>) =>
    map as unknown as FeatureToggleState

const baseProps = {
    toggles: toggles({}),
    writable: false,
    onToggle: vi.fn() as (name: FeatureToggleName, enabled: boolean) => void,
}

describe('GlobalTogglesSection', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('shows the writable note when the toggles can be changed', () => {
        mockStore()
        render(<GlobalTogglesSection {...baseProps} writable={true} />)
        expect(
            screen.getByText(/Changes apply right away, except where marked/),
        ).toBeInTheDocument()
    })

    test('shows the external note when writable=false', () => {
        mockStore()
        render(<GlobalTogglesSection {...baseProps} writable={false} />)
        expect(
            screen.getByText(/managed outside the panel/),
        ).toBeInTheDocument()
    })

    test('groups the flags by category, in a fixed order', () => {
        mockStore([
            feature('MODERATION', 'moderation'),
            feature('LASTFM_INTEGRATION', 'integrations'),
            feature('AUTOPLAY', 'music'),
            feature('EMBED_BUILDER', 'community'),
        ])
        render(<GlobalTogglesSection {...baseProps} />)

        const headings = screen
            .getAllByRole('heading', { level: 3 })
            .map((h) => h.textContent)
        expect(headings).toEqual([
            'Music',
            'Integrations',
            'Moderation',
            'Community',
        ])
        expect(
            within(screen.getByTestId('flags-category-music')).getByTestId(
                'feature-card-AUTOPLAY',
            ),
        ).toBeInTheDocument()
        expect(
            within(
                screen.getByTestId('flags-category-integrations'),
            ).getByTestId('feature-card-LASTFM_INTEGRATION'),
        ).toBeInTheDocument()
    })

    test('keeps a flag without a category in an "Other" group', () => {
        mockStore([feature('AUTOPLAY', 'music'), feature('NEW_FLAG')])
        render(<GlobalTogglesSection {...baseProps} />)
        expect(
            within(screen.getByTestId('flags-category-other')).getByTestId(
                'feature-card-NEW_FLAG',
            ),
        ).toBeInTheDocument()
    })

    test('hides empty categories', () => {
        mockStore([feature('AUTOPLAY', 'music')])
        render(<GlobalTogglesSection {...baseProps} />)
        expect(
            screen.queryByTestId('flags-category-moderation'),
        ).not.toBeInTheDocument()
    })

    test('counts the flags that are on, overall and per category', () => {
        mockStore([
            feature('AUTOPLAY', 'music'),
            feature('LYRICS', 'music'),
            feature('MODERATION', 'moderation'),
        ])
        render(
            <GlobalTogglesSection
                {...baseProps}
                toggles={toggles({ AUTOPLAY: true, MODERATION: true })}
                sources={{ LYRICS: 'database' }}
            />,
        )
        expect(screen.getByTestId('flags-summary')).toHaveTextContent(
            '2 of 3 on · 1 changed in the panel',
        )
        expect(screen.getByTestId('flags-category-music')).toHaveTextContent(
            '1 of 2 on',
        )
    })

    test('marks the flags saved in the panel', () => {
        mockStore([feature('AUTOPLAY', 'music'), feature('LYRICS', 'music')])
        render(
            <GlobalTogglesSection
                {...baseProps}
                sources={{ AUTOPLAY: 'database', LYRICS: 'environment' }}
            />,
        )
        expect(screen.getByTestId('feature-card-AUTOPLAY')).toHaveAttribute(
            'data-changed',
            'true',
        )
        expect(screen.getByTestId('feature-card-LYRICS')).toHaveAttribute(
            'data-changed',
            'false',
        )
    })

    test('defaults a missing toggle to off', () => {
        mockStore([feature('AUTOPLAY', 'music')])
        render(<GlobalTogglesSection {...baseProps} />)
        expect(screen.getByTestId('feature-card-AUTOPLAY')).toHaveAttribute(
            'data-enabled',
            'false',
        )
    })

    test.each([
        [false, true, 'true'],
        [true, true, 'false'],
        [true, false, 'true'],
    ])(
        'writable=%s canEdit=%s gives readOnly=%s',
        (writable, canEdit, readOnly) => {
            mockStore([feature('AUTOPLAY', 'music')])
            render(
                <GlobalTogglesSection
                    {...baseProps}
                    writable={writable}
                    canEdit={canEdit}
                />,
            )
            expect(screen.getByTestId('feature-card-AUTOPLAY')).toHaveAttribute(
                'data-readonly',
                readOnly,
            )
        },
    )

    test('a viewer who cannot edit does not get the external note', () => {
        mockStore([feature('AUTOPLAY', 'music')])
        render(
            <GlobalTogglesSection
                {...baseProps}
                writable={true}
                canEdit={false}
            />,
        )
        expect(
            screen.queryByText(/managed outside the panel/),
        ).not.toBeInTheDocument()
        expect(screen.queryByText(/apply right away/)).not.toBeInTheDocument()
    })

    test('fires onToggle with the flag name and new state', async () => {
        const user = userEvent.setup()
        const onToggle = vi.fn() as (
            name: FeatureToggleName,
            enabled: boolean,
        ) => void
        mockStore([feature('AUTOPLAY', 'music')])
        render(
            <GlobalTogglesSection
                {...baseProps}
                toggles={toggles({ AUTOPLAY: false })}
                writable={true}
                onToggle={onToggle}
            />,
        )
        await user.click(screen.getByTestId('feature-card-AUTOPLAY'))
        expect(onToggle).toHaveBeenCalledWith('AUTOPLAY', true)
    })
})
