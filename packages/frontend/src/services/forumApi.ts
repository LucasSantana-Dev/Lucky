import type { AxiosInstance } from 'axios'
import { ApiError } from './ApiError'

export interface ForumThread {
    threadId: string
    slug: string
    title: string
    archived: boolean
    url: string
}

export function createForumApi(client: AxiosInstance) {
    return {
        getThread: async (
            guildId: string,
            slug: string,
        ): Promise<ForumThread | null> => {
            try {
                // The API answers a miss with 200 and null
                const res = await client.get<ForumThread | null>(
                    `/guilds/${guildId}/threads/${slug}`,
                )
                return res.data ?? null
            } catch (err: unknown) {
                // Older API builds still answer a miss with 404
                if (err instanceof ApiError && err.isNotFound) return null
                throw err
            }
        },
    }
}
