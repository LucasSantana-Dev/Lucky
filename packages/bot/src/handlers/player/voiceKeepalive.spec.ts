import { EventEmitter } from 'node:events'
import { partial } from '../../../tests/utils/partial.js'
import { observeKeepalive } from './voiceKeepalive'

function fixture() {
    const udp = new EventEmitter()
    const connection = Object.assign(new EventEmitter(), {
        state: { status: 'ready', networking: { state: { udp } } },
    })
    return { udp, connection, monitor: observeKeepalive(partial(connection)) }
}

function echo(socket: EventEmitter, seq: number) {
    const packet = Buffer.alloc(8)
    packet.writeUInt32LE(seq)
    socket.emit('message', packet)
}

describe('passive UDP keepalive telemetry', () => {
    afterEach(() => {
        jest.useRealTimers()
    })

    it('ignores unrelated datagrams and reports insufficient evidence', () => {
        const { udp, monitor } = fixture()
        udp.emit('message', Buffer.alloc(120))
        udp.emit('message', Buffer.alloc(8, 1))
        expect(monitor.flush()).toEqual({
            keepaliveReceived: 'unknown',
            keepaliveMissing: 'unknown',
            keepaliveSpacingDeviationMs: 'unknown',
        })
        echo(udp, 0)
        expect(monitor.flush()).toMatchObject({
            keepaliveReceived: '1',
            keepaliveMissing: 'unknown',
        })
    })

    it('handles wraparound, ignores duplicates and late arrivals, resets totals per window', () => {
        jest.useFakeTimers()
        const { udp, monitor } = fixture()
        echo(udp, 0xffffffff)
        jest.advanceTimersByTime(5020)
        echo(udp, 0)
        echo(udp, 0)
        echo(udp, 0xffffffff)
        expect(monitor.flush()).toEqual({
            keepaliveReceived: '2',
            keepaliveMissing: '0',
            keepaliveSpacingDeviationMs: '20',
        })
        echo(udp, 3)
        expect(monitor.flush()).toEqual({
            keepaliveReceived: '1',
            keepaliveMissing: '2',
            keepaliveSpacingDeviationMs: 'unknown',
        })
    })

    it('rebases on large jumps and socket replacement, then detaches', () => {
        const { udp, connection, monitor } = fixture()
        echo(udp, 1)
        echo(udp, 900)
        const replacement = new EventEmitter()
        connection.state.networking.state.udp = replacement
        connection.emit('stateChange')
        expect(udp.listenerCount('message')).toBe(0)
        echo(replacement, 902)
        expect(monitor.flush()).toMatchObject({
            keepaliveReceived: '3',
            keepaliveMissing: 'unknown',
        })
        monitor.stop()
        expect(replacement.listenerCount('message')).toBe(0)
        expect(connection.listenerCount('stateChange')).toBe(0)
    })
})
