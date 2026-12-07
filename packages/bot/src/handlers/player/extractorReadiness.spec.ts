import type { Player } from 'discord-player'
import {
    trackExtractorRegistration,
    whenExtractorsReady,
} from './extractorReadiness'

const makePlayer = (): Player => ({}) as Player

describe('whenExtractorsReady', () => {
    afterEach(() => {
        jest.useRealTimers()
    })

    it('resolves true at once for a player with no tracked registration', async () => {
        await expect(whenExtractorsReady(makePlayer(), 1_000)).resolves.toBe(
            true,
        )
    })

    it('waits for the registration and resolves true when it finishes', async () => {
        const player = makePlayer()
        let finish: () => void = () => undefined
        trackExtractorRegistration(
            player,
            new Promise<void>((resolve) => {
                finish = resolve
            }),
        )
        let settled = false
        const ready = whenExtractorsReady(player, 5_000).then((value) => {
            settled = true
            return value
        })
        await Promise.resolve()
        expect(settled).toBe(false)
        finish()
        await expect(ready).resolves.toBe(true)
    })

    it('resolves true when the registration rejects, never throwing', async () => {
        const player = makePlayer()
        trackExtractorRegistration(player, Promise.reject(new Error('boom')))
        await expect(whenExtractorsReady(player, 1_000)).resolves.toBe(true)
    })

    it('resolves false once the wait runs out on a stuck registration', async () => {
        jest.useFakeTimers()
        const player = makePlayer()
        trackExtractorRegistration(player, new Promise<void>(() => undefined))
        const ready = whenExtractorsReady(player, 8_000)
        jest.advanceTimersByTime(8_000)
        await expect(ready).resolves.toBe(false)
    })
})
