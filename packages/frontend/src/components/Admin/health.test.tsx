import { describe, expect, test } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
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
        const expected = {
            new: ['New', 2],
            testing: ['Testing', 3],
            active: ['Active', 10],
            at_risk: ['At risk', 4],
            dormant: ['Dormant', 5],
            inactive: ['Inactive', 6],
            never_played: ['Never played', 7],
            left: ['Left', 11],
        } as const
        const links = screen.getAllByRole('link')
        expect(links).toHaveLength(8)
        for (const [state, [label, count]] of Object.entries(expected)) {
            const link = links.find(
                (l) => l.getAttribute('data-health') === state,
            )
            expect(link).toBeDefined()
            expect(link).toHaveAttribute(
                'href',
                `/admin/servers?health=${state}`,
            )
            expect(link).toHaveTextContent(label)
            expect(link).toHaveTextContent(String(count))
        }
        expect(screen.getByRole('img')).toHaveAccessibleName(
            /Active: 10, Testing: 3/,
        )
    })
})

describe('HealthBadge', () => {
    test('explains its rule with a focusable hint by default', async () => {
        render(<HealthBadge health='dormant' />)
        expect(screen.getByText('Dormant')).toBeInTheDocument()
        fireEvent.click(
            screen.getByRole('button', { name: 'What is Dormant?' }),
        )
        expect(await screen.findByRole('tooltip')).toHaveTextContent(
            'Last song was 14 to 30 days ago.',
        )
    })

    test('the glossary can turn the hint off', () => {
        render(<HealthBadge health='dormant' withHint={false} />)
        expect(screen.queryByRole('button')).not.toBeInTheDocument()
    })
})
