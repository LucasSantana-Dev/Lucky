import type { ChatInputCommandInteraction } from 'discord.js'
import {
    acknowledgeAndTranslate,
    deferSafely,
    TRANSLATOR_BUDGET_MS,
} from './acknowledgeAndTranslate'

jest.mock('@lucky/shared/utils', () => ({ debugLog: jest.fn() }))
const translatorMock = jest.fn()
jest.mock('./translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) => translatorMock(...args),
}))

const make = (over: Record<string, unknown> = {}) =>
    ({
        deferred: false,
        replied: false,
        guildId: 'g1',
        deferReply: jest.fn().mockResolvedValue(undefined),
        ...over,
    }) as unknown as ChatInputCommandInteraction

describe('acknowledgeAndTranslate', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        translatorMock.mockReset().mockResolvedValue('T')
    })
    afterEach(() => jest.useRealTimers())

    const slowly = (ms: number) =>
        translatorMock.mockImplementation(
            () =>
                new Promise((resolve) => {
                    setTimeout(() => resolve('T'), ms)
                }),
        )

    it('leaves the first answer to the reply when the language is at hand', async () => {
        const i = make()
        await expect(acknowledgeAndTranslate(i)).resolves.toBe('T')
        expect(i.deferReply).not.toHaveBeenCalled()
        expect(jest.getTimerCount()).toBe(0)
    })

    it('defers when the lookup is slow', async () => {
        slowly(TRANSLATOR_BUDGET_MS + 500)
        const i = make()
        const t = acknowledgeAndTranslate(i)
        await jest.advanceTimersByTimeAsync(TRANSLATOR_BUDGET_MS - 1)
        expect(i.deferReply).not.toHaveBeenCalled()
        await jest.advanceTimersByTimeAsync(1)
        expect(i.deferReply).toHaveBeenCalledTimes(1)
        await jest.advanceTimersByTimeAsync(500)
        await expect(t).resolves.toBe('T')
    })

    it('does not defer twice', async () => {
        slowly(TRANSLATOR_BUDGET_MS + 500)
        const i = make({ deferred: true })
        const t = acknowledgeAndTranslate(i)
        await jest.advanceTimersByTimeAsync(TRANSLATOR_BUDGET_MS + 500)
        await expect(t).resolves.toBe('T')
        expect(i.deferReply).not.toHaveBeenCalled()
    })

    it('still translates when the defer fails', async () => {
        slowly(TRANSLATOR_BUDGET_MS + 500)
        const i = make({
            deferReply: jest.fn().mockRejectedValue(new Error('10062')),
        })
        const t = acknowledgeAndTranslate(i)
        await jest.advanceTimersByTimeAsync(TRANSLATOR_BUDGET_MS + 500)
        await expect(t).resolves.toBe('T')
        expect(i.deferReply).toHaveBeenCalledTimes(1)
    })
})

describe('deferSafely', () => {
    it('tells Discord to wait', async () => {
        const i = make()
        await deferSafely(i)
        expect(i.deferReply).toHaveBeenCalledTimes(1)
    })

    it.each(['deferred', 'replied'])('does nothing once %s', async (state) => {
        const i = make({ [state]: true })
        await deferSafely(i)
        expect(i.deferReply).not.toHaveBeenCalled()
    })

    it('never throws', async () => {
        const i = make({
            deferReply: jest.fn().mockRejectedValue(new Error('10062')),
        })
        await expect(deferSafely(i)).resolves.toBeUndefined()
    })
})
