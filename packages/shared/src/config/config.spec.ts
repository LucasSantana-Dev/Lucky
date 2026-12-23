import { afterEach, describe, expect, it, jest } from '@jest/globals'

const NAME = 'PLAYER_CONNECTION_TIMEOUT'
const original = process.env[NAME]

async function timeoutWith(value: string | undefined): Promise<number> {
    jest.resetModules()
    if (value === undefined) delete process.env[NAME]
    else process.env[NAME] = value
    const { ENVIRONMENT_CONFIG } = await import('./config')
    return ENVIRONMENT_CONFIG.PLAYER.CONNECTION_TIMEOUT
}

afterEach(() => {
    if (original === undefined) delete process.env[NAME]
    else process.env[NAME] = original
})

describe('voice connection timeout', () => {
    it('waits 15 s when nothing is set', async () => {
        expect(await timeoutWith(undefined)).toBe(15000)
    })

    it('ignores the short value the old .env.example shipped', async () => {
        expect(await timeoutWith('5000')).toBe(15000)
    })

    it('keeps a longer value', async () => {
        expect(await timeoutWith('30000')).toBe(30000)
    })
})
