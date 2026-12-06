import { describe, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HealthBadge, HealthBar } from './health'
import { overview } from '@/test/adminFixtures'

describe('HealthBar', () => {
    test('each state links to Servers filtered by it, with its count', () => {
        render(
            <MemoryRouter>
                <HealthBar
                    health={overview().health}
                    linkFor={(s) => `/admin/servers?health=${s}`}
                />
            </MemoryRouter>,
        )
        const atRisk = screen.getByRole('link', { name: /At risk/ })
        expect(atRisk).toHaveAttribute('href', '/admin/servers?health=at_risk')
        expect(atRisk).toHaveTextContent('4')
        expect(screen.getAllByRole('link')).toHaveLength(8)
        expect(screen.getByRole('img')).toHaveAccessibleName(
            /Active: 10, Testing: 3/,
        )
    })
})

describe('HealthBadge', () => {
    test('shows the label with its rule as a hint', () => {
        render(<HealthBadge health='dormant' withHint />)
        expect(screen.getByText('Dormant')).toHaveAttribute(
            'title',
            'Last song was 14 to 30 days ago.',
        )
        expect(
            screen.getByRole('button', { name: 'What is Dormant?' }),
        ).toBeInTheDocument()
    })
})
