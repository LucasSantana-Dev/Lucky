const pushMock = jest.fn()
const warnLogMock = jest.fn()
const incMock = jest.fn()
const observeMock = jest.fn()
const infoLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...a: unknown[]) => warnLogMock(...a),
    infoLog: (...a: unknown[]) => infoLogMock(...a),
}))
jest.mock('./commandEventBuffer', () => ({
    getCommandEventBuffer: () => ({
        push: (...a: unknown[]) => pushMock(...a),
    }),
}))
jest.mock('./prometheus', () => ({
    commandsTotal: { inc: (...a: unknown[]) => incMock(...a) },
    commandDurationSeconds: { observe: (...a: unknown[]) => observeMock(...a) },
}))

import { recordCommandEvent } from './recordCommandEvent'

const interaction = (over: Record<string, unknown> = {}) =>
    ({
        commandName: 'play',
        user: { id: 'u1' },
        guild: { id: 'g1', shardId: 2 },
        options: { getSubcommand: () => 'song' },
        client: { shard: { ids: [5] } },
        ...over,
    }) as any

describe('recordCommandEvent', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        pushMock.mockReset()
        incMock.mockReset()
        observeMock.mockReset()
        warnLogMock.mockReset()
        infoLogMock.mockReset()
    })

    it('logs one timing line with the receive delay', () => {
        recordCommandEvent({
            interaction: interaction({ id: '9', createdTimestamp: 1_000 }),
            kind: 'slash',
            outcome: 'ok',
            startedAt: 1_250,
            known: true,
        })
        expect(infoLogMock).toHaveBeenCalledWith({
            message: 'Command timing',
            data: expect.objectContaining({
                command: 'play',
                kind: 'slash',
                outcome: 'ok',
                receiveDelayMs: 250,
                firstResponseMs: null,
                gateMs: null,
            }),
        })
    })

    it('names the panel button pressed, and never a free-form customId', () => {
        recordCommandEvent({
            interaction: interaction({ customId: 'music_stop' }),
            kind: 'component',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
            commandName: 'music_button',
        })
        recordCommandEvent({
            interaction: interaction({ customId: 'queue_page:123456:2' }),
            kind: 'component',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
            commandName: 'queue_button',
        })
        recordCommandEvent({
            interaction: interaction({ customId: 'music_play_now:123456' }),
            kind: 'component',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
            commandName: 'music_button',
        })
        expect(infoLogMock.mock.calls[0][0].data.button).toBe('music_stop')
        expect(infoLogMock.mock.calls[1][0].data.button).toBeUndefined()
        expect(infoLogMock.mock.calls[2][0].data.button).toBe('music_play_now')
    })

    it('keeps the row and metrics when the timing log throws', () => {
        infoLogMock.mockImplementation(() => {
            throw new Error('log down')
        })
        recordCommandEvent({
            interaction: interaction(),
            kind: 'slash',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
        })
        expect(pushMock).toHaveBeenCalledTimes(1)
        expect(observeMock).toHaveBeenCalledTimes(1)
        expect(warnLogMock).not.toHaveBeenCalled()
    })

    it('pushes a row and updates metrics without guild/user labels', () => {
        recordCommandEvent({
            interaction: interaction(),
            kind: 'slash',
            outcome: 'ok',
            startedAt: Date.now() - 50,
            known: true,
        })
        expect(incMock).toHaveBeenCalledWith({
            command: 'play',
            kind: 'slash',
            outcome: 'ok',
        })
        expect(observeMock).toHaveBeenCalledWith(
            { command: 'play' },
            expect.any(Number),
        )
        expect(pushMock).toHaveBeenCalledWith(
            expect.objectContaining({
                guildId: 'g1',
                userId: 'u1',
                command: 'play',
                subcommand: 'song',
                shardId: 2,
                errorClass: null,
            }),
        )
    })

    it('uses the commandName override for component interactions', () => {
        recordCommandEvent({
            interaction: interaction({
                commandName: undefined,
                customId: 'music_skip',
                options: undefined,
            }),
            kind: 'component',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
            commandName: 'music_button',
        })
        expect(incMock).toHaveBeenCalledWith({
            command: 'music_button',
            kind: 'component',
            outcome: 'ok',
        })
        expect(pushMock).toHaveBeenCalledWith(
            expect.objectContaining({
                command: 'music_button',
                subcommand: null,
                kind: 'component',
            }),
        )
    })

    it('falls back to "unknown" when a known event has no name at all', () => {
        recordCommandEvent({
            interaction: interaction({ commandName: undefined }),
            kind: 'component',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
        })
        expect(incMock).toHaveBeenCalledWith(
            expect.objectContaining({ command: 'unknown' }),
        )
    })

    it('maps unknown commands to "unknown" and uses client shard fallback', () => {
        recordCommandEvent({
            interaction: interaction({
                commandName: 'raw-user-input',
                guild: null,
            }),
            kind: 'slash',
            outcome: 'user_error',
            startedAt: Date.now(),
            known: false,
        })
        expect(incMock).toHaveBeenCalledWith(
            expect.objectContaining({ command: 'unknown' }),
        )
        expect(pushMock).toHaveBeenCalledWith(
            expect.objectContaining({
                command: 'unknown',
                guildId: null,
                subcommand: null,
                shardId: 5,
            }),
        )
    })

    it('never throws and warns when recording fails', () => {
        pushMock.mockImplementation(() => {
            throw new Error('boom')
        })
        expect(() =>
            recordCommandEvent({
                interaction: interaction(),
                kind: 'slash',
                outcome: 'ok',
                startedAt: Date.now(),
                known: true,
            }),
        ).not.toThrow()
        expect(warnLogMock).toHaveBeenCalledTimes(1)
    })

    it('still pushes the DB row when a prometheus call throws', () => {
        incMock.mockImplementationOnce(() => {
            throw new Error('prom boom')
        })
        recordCommandEvent({
            interaction: interaction(),
            kind: 'slash',
            outcome: 'ok',
            startedAt: Date.now(),
            known: true,
        })
        expect(pushMock).toHaveBeenCalledTimes(1)
    })
})
