import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import FeatureCard from './FeatureCard'
import type { Feature, FeatureToggleName } from '@/types'

const base: Feature = {
    name: 'LASTFM_INTEGRATION' as FeatureToggleName,
    description: 'raw backend text',
    category: 'integrations',
    appliesOn: 'immediately',
    defaultEnabled: true,
}

describe('FeatureCard', () => {
    test('shows the translated name and description of a known flag', () => {
        render(<FeatureCard feature={base} enabled onToggle={vi.fn()} />)
        expect(screen.getByText('Last.fm')).toBeInTheDocument()
        expect(screen.getByText(/The \/lastfm command/)).toBeInTheDocument()
        expect(screen.getByText('On')).toBeInTheDocument()
    })

    test('falls back to the backend text for an unknown flag', () => {
        render(
            <FeatureCard
                feature={{
                    ...base,
                    name: 'BRAND_NEW' as FeatureToggleName,
                }}
                enabled={false}
                onToggle={vi.fn()}
            />,
        )
        expect(screen.getByText('Brand New')).toBeInTheDocument()
        expect(screen.getByText('raw backend text')).toBeInTheDocument()
        expect(screen.getByText('Off')).toBeInTheDocument()
    })

    test('says when the panel value differs from the default', () => {
        render(
            <FeatureCard
                feature={base}
                enabled={false}
                changedInPanel
                onToggle={vi.fn()}
            />,
        )
        expect(
            screen.getByText('Changed in the panel (default: On)'),
        ).toBeInTheDocument()
    })

    test('marks flags that fully apply only after a restart', () => {
        render(
            <FeatureCard
                feature={{ ...base, appliesOn: 'restart' }}
                enabled
                onToggle={vi.fn()}
            />,
        )
        expect(
            screen.getByText('Fully applies after a bot restart'),
        ).toBeInTheDocument()
    })

    test('a read-only card has a disabled switch', () => {
        render(
            <FeatureCard feature={base} enabled readOnly onToggle={vi.fn()} />,
        )
        expect(
            screen.getByRole('switch', { name: 'Switch Last.fm on or off' }),
        ).toBeDisabled()
    })
})
