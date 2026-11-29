import { describe, test, expect } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import HeaderSearch from './HeaderSearch'

function Where() {
    const location = useLocation()
    return <p data-testid='where'>{location.pathname + location.search}</p>
}

const renderSearch = () =>
    render(
        <MemoryRouter initialEntries={['/overview']}>
            <HeaderSearch />
            <Routes>
                <Route path='*' element={<Where />} />
            </Routes>
        </MemoryRouter>,
    )

describe('HeaderSearch', () => {
    test('sends the query to the player page', () => {
        renderSearch()
        const input = screen.getByRole('searchbox')
        fireEvent.change(input, { target: { value: ' blink 182 ' } })
        fireEvent.submit(screen.getByRole('search'))
        expect(screen.getByTestId('where')).toHaveTextContent(
            '/music?q=blink%20182',
        )
        expect(input).toHaveValue('')
    })

    test('ignores an empty query', () => {
        renderSearch()
        fireEvent.submit(screen.getByRole('search'))
        expect(screen.getByTestId('where')).toHaveTextContent('/overview')
    })
})
