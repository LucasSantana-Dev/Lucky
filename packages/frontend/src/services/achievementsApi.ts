import type { AxiosInstance } from 'axios'

export type EarnedAchievement = {
    key: string
    emoji: string
    name: string
    description: string
    earnedAt: string | null
}

export type AchievementsResponse = {
    heading: string
    achievements: EarnedAchievement[]
}

export function createAchievementsApi(client: AxiosInstance) {
    return {
        /** GET /me/achievements: the member's earned badges, already named. */
        get: async (language: string): Promise<AchievementsResponse> => {
            const response = await client.get<AchievementsResponse>(
                '/me/achievements',
                { params: { lang: language } },
            )
            return {
                heading: response.data.heading,
                achievements: Array.isArray(response.data.achievements)
                    ? response.data.achievements
                    : [],
            }
        },
    }
}
