import {
    TIMING_ENTRY_TTL_MS,
    installCommandTiming,
    noteGateMs,
    noteRestResponse,
    resetCommandTimingForTests,
    takeCommandTiming,
} from './commandTiming'

const callback = (id: string) => ({
    method: 'POST',
    path: `/interactions/${id}/tok/callback?with_response=true`,
})

describe('commandTiming', () => {
    beforeEach(() => resetCommandTimingForTests())

    it('reports the first callback response, the receive delay and the gate time', () => {
        noteRestResponse(callback('111'), 1_300)
        noteRestResponse(callback('111'), 2_000)
        noteGateMs('111', 12)

        expect(
            takeCommandTiming({ id: '111', createdTimestamp: 900 }, 1_000),
        ).toEqual({ receiveDelayMs: 100, firstResponseMs: 300, gateMs: 12 })
    })

    it('ignores other routes and forgets an interaction once read', () => {
        noteRestResponse(
            { method: 'PATCH', path: '/webhooks/1/tok/messages/@original' },
            5,
        )
        noteRestResponse(callback('222'), 1_500)
        takeCommandTiming({ id: '222' }, 1_000)

        expect(takeCommandTiming({ id: '222' }, 1_000)).toEqual({
            receiveDelayMs: null,
            firstResponseMs: null,
            gateMs: null,
        })
    })

    it('drops entries nobody read after the TTL', () => {
        noteRestResponse(callback('333'), 0)
        noteRestResponse(callback('444'), TIMING_ENTRY_TTL_MS + 1)

        expect(takeCommandTiming({ id: '333' }, 0).firstResponseMs).toBeNull()
        expect(
            takeCommandTiming({ id: '444' }, TIMING_ENTRY_TTL_MS)
                .firstResponseMs,
        ).toBe(1)
    })

    it('listens on the REST client and skips a client without one', () => {
        const listeners: Array<(r: { path?: string }) => void> = []
        installCommandTiming({
            on: (_event, listener) => listeners.push(listener),
        })
        installCommandTiming(undefined)

        listeners[0](callback('555'))
        expect(
            takeCommandTiming({ id: '555' }, 0).firstResponseMs,
        ).not.toBeNull()
    })
})
