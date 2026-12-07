import { describe, expect, test, vi, afterEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import VolumeControl, { DRAFT_TIMEOUT_MS } from './VolumeControl'

afterEach(() => {
    vi.useRealTimers()
})

describe('VolumeControl', () => {
    test('follows the volume the bot reports while idle', () => {
        const { rerender } = render(
            <VolumeControl volume={40} onChange={vi.fn()} />,
        )
        const slider = screen.getByRole('slider', { name: 'Volume' })
        expect(slider).toHaveValue('40')
        rerender(<VolumeControl volume={65} onChange={vi.fn()} />)
        expect(slider).toHaveValue('65')
    })

    test('keeps the dragged value until the bot reports it back', () => {
        const onChange = vi.fn()
        const { rerender } = render(
            <VolumeControl volume={50} onChange={onChange} />,
        )
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '20' } })
        fireEvent.pointerUp(slider)
        fireEvent.blur(slider)
        expect(onChange).toHaveBeenCalledTimes(1)
        // An update sent before the bot applied the change does not snap back.
        rerender(<VolumeControl volume={50} onChange={onChange} />)
        expect(slider).toHaveValue('20')
        rerender(<VolumeControl volume={20} onChange={onChange} />)
        rerender(<VolumeControl volume={30} onChange={onChange} />)
        expect(slider).toHaveValue('30')
    })

    test('falls back to the reported volume when the command is lost', () => {
        vi.useFakeTimers()
        render(<VolumeControl volume={50} onChange={vi.fn()} />)
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '90' } })
        fireEvent.keyUp(slider, { key: 'ArrowRight' })
        expect(slider).toHaveValue('90')
        act(() => {
            vi.advanceTimersByTime(DRAFT_TIMEOUT_MS)
        })
        expect(slider).toHaveValue('50')
    })

    test('sends a drag whose release never arrives once it rests', () => {
        vi.useFakeTimers()
        const onChange = vi.fn()
        render(<VolumeControl volume={50} onChange={onChange} />)
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '15' } })
        expect(onChange).not.toHaveBeenCalled()
        act(() => {
            vi.advanceTimersByTime(DRAFT_TIMEOUT_MS)
        })
        expect(onChange).toHaveBeenCalledWith(15)
    })

    test('sends the drag when the pointer is cancelled', () => {
        const onChange = vi.fn()
        render(<VolumeControl volume={50} onChange={onChange} />)
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '25' } })
        fireEvent.pointerCancel(slider)
        expect(onChange).toHaveBeenCalledWith(25)
    })

    test('does not send the volume it already has', () => {
        const onChange = vi.fn()
        render(<VolumeControl volume={50} onChange={onChange} />)
        const slider = screen.getByRole('slider', { name: 'Volume' })
        fireEvent.change(slider, { target: { value: '50' } })
        fireEvent.pointerUp(slider)
        expect(onChange).not.toHaveBeenCalled()
    })

    test('mutes and brings the last volume back', () => {
        const onChange = vi.fn()
        const { rerender } = render(
            <VolumeControl volume={35} onChange={onChange} />,
        )
        fireEvent.click(screen.getByRole('button', { name: 'Mute' }))
        expect(onChange).toHaveBeenLastCalledWith(0)
        rerender(<VolumeControl volume={0} onChange={onChange} />)
        fireEvent.click(screen.getByRole('button', { name: 'Unmute' }))
        expect(onChange).toHaveBeenLastCalledWith(35)
    })

    test('does nothing while disabled', () => {
        render(<VolumeControl volume={50} disabled onChange={vi.fn()} />)
        expect(screen.getByRole('slider', { name: 'Volume' })).toBeDisabled()
        expect(screen.getByRole('button', { name: 'Mute' })).toBeDisabled()
    })
})
