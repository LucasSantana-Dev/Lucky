import type { EventEmitter } from 'node:events'
import type { GuildQueue } from 'discord-player'

type Connection = NonNullable<GuildQueue['dispatcher']>['voiceConnection']

// discord-voip sends a uint32 little-endian counter followed by four
// zero bytes every five seconds. Only observe echoes on its existing socket.
const INTERVAL_MS = 5000
const MAX_STEP = 12 // Rebase across discontinuities longer than a minute.

function readySocket(connection: Connection): EventEmitter | undefined {
    const state = connection?.state
    const network =
        state?.status === 'ready' ? state.networking?.state : undefined
    return network && 'udp' in network ? network.udp : undefined
}

export function observeKeepalive(connection: Connection) {
    let socket: EventEmitter | undefined
    let previous: { seq: number; at: number } | undefined
    let received = 0
    let pairs = 0
    let missing = 0
    let consecutive = 0
    let deviation = 0

    function onMessage(packet: Buffer) {
        if (
            !Buffer.isBuffer(packet) ||
            packet.length !== 8 ||
            packet.readUInt32LE(4) !== 0
        )
            return
        const seq = packet.readUInt32LE(0)
        const at = performance.now()
        if (previous) {
            const step = (seq - previous.seq) >>> 0
            if (!step || step >= 0x80000000) return // duplicate or late
            if (step <= MAX_STEP) {
                pairs++
                missing += step - 1
                if (step === 1) {
                    consecutive++
                    deviation += Math.abs(at - previous.at - INTERVAL_MS)
                }
            }
        }
        received++
        previous = { seq, at }
    }

    function stop() {
        connection?.off?.('stateChange', attach)
        socket?.off?.('message', onMessage)
        socket = undefined
        previous = undefined
    }

    function attach() {
        try {
            const next = readySocket(connection)
            if (socket === next) return
            socket?.off?.('message', onMessage)
            previous = undefined
            socket = next
            socket?.on?.('message', onMessage)
        } catch {
            // Voice internals may change. Monitoring must not interrupt playback.
            stop()
        }
    }

    connection?.on?.('stateChange', attach)
    attach()
    return {
        stop,
        flush(): Record<string, string> {
            const fields = {
                keepaliveReceived: received ? String(received) : 'unknown',
                keepaliveMissing: pairs ? String(missing) : 'unknown',
                keepaliveSpacingDeviationMs: consecutive
                    ? String(Math.round(deviation / consecutive))
                    : 'unknown',
            }
            received = pairs = missing = consecutive = deviation = 0
            return fields
        },
    }
}
