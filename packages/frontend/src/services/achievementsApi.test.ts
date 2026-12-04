import { describe, expect, test, vi } from 'vitest'
import type { AxiosInstance } from 'axios'
import { createAchievementsApi } from './achievementsApi'

describe('achievementsApi', () => {
    test('asks in the panel language and keeps the list', async () => {
        const get = vi.fn().mockResolvedValue({
            data: {
                heading: 'Conquistas',
                achievements: [{ key: 'streak_7' }],
            },
        })
        const api = createAchievementsApi({ get } as unknown as AxiosInstance)

        const result = await api.get('pt-BR')

        expect(get).toHaveBeenCalledWith('/me/achievements', {
            params: { lang: 'pt-BR' },
        })
        expect(result.achievements).toHaveLength(1)
    })

    test('treats a missing list as no badges', async () => {
        const get = vi.fn().mockResolvedValue({ data: { heading: 'X' } })
        const api = createAchievementsApi({ get } as unknown as AxiosInstance)

        expect((await api.get('en')).achievements).toEqual([])
    })
})
