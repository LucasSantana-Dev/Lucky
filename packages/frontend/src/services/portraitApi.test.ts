import { describe, expect, it, vi } from 'vitest'
import type { AxiosInstance } from 'axios'
import { createPortraitApi } from './portraitApi'

function client(status: number, data: Blob, headers = {}) {
    const get = vi.fn().mockResolvedValue({ status, data, headers })
    return { api: createPortraitApi({ get } as unknown as AxiosInstance), get }
}

const json = (body: object) =>
    new Blob([JSON.stringify(body)], { type: 'application/json' })

describe('portraitApi.get', () => {
    it('returns the image and the unlock end', async () => {
        const image = new Blob(['jpeg'], { type: 'image/jpeg' })
        const { api, get } = client(200, image, {
            'x-portrait-unlocked-until': '2026-12-04T08:00:00.000Z',
        })

        const result = await api.get('pt-BR')

        expect(result).toEqual({
            kind: 'ready',
            image,
            unlockedUntil: new Date('2026-12-04T08:00:00.000Z'),
        })
        expect(get.mock.calls[0][1]).toMatchObject({
            params: { lang: 'pt-BR' },
            responseType: 'blob',
        })
    })

    it('reads the vote link when locked', async () => {
        const { api } = client(
            403,
            json({ error: 'locked', voteUrl: 'https://top.gg/bot/1/vote' }),
        )

        await expect(api.get('en')).resolves.toEqual({
            kind: 'locked',
            voteUrl: 'https://top.gg/bot/1/vote',
        })
    })

    it('reads how many requests are missing', async () => {
        const { api } = client(
            409,
            json({ error: 'not_enough', plays: 2, min: 5 }),
        )

        await expect(api.get('en')).resolves.toEqual({
            kind: 'not_enough',
            plays: 2,
            min: 5,
        })
    })

    it('treats a 403 without a vote link as unavailable', async () => {
        const { api } = client(403, new Blob(['nope']))

        await expect(api.get('en')).resolves.toEqual({ kind: 'unavailable' })
    })
})
