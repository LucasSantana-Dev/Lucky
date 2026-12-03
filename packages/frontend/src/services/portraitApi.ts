import type { AxiosInstance } from 'axios'

/** GET /me/portrait: the member's music portrait, or why it can't be drawn. */
export type PortraitResult =
    | { kind: 'ready'; image: Blob; unlockedUntil: Date | null }
    | { kind: 'locked'; voteUrl: string }
    | { kind: 'not_enough'; plays: number; min: number }
    | { kind: 'unavailable' }

async function readJson(data: unknown): Promise<Record<string, unknown>> {
    if (!(data instanceof Blob)) return {}
    try {
        const parsed: unknown = JSON.parse(await data.text())
        return parsed && typeof parsed === 'object'
            ? (parsed as Record<string, unknown>)
            : {}
    } catch {
        return {}
    }
}

function parseDate(raw: unknown): Date | null {
    if (typeof raw !== 'string') return null
    const date = new Date(raw)
    return Number.isNaN(date.getTime()) ? null : date
}

export function createPortraitApi(client: AxiosInstance) {
    return {
        /**
         * Reads every answer as a blob: the image on 200, a JSON body on
         * 403 (no vote), 409 (too few requests) and 503 (renderer down).
         */
        get: async (language: string): Promise<PortraitResult> => {
            const response = await client.get<Blob>('/me/portrait', {
                params: { lang: language },
                responseType: 'blob',
                // Rendering takes about a second, more on a cold sidecar.
                timeout: 30_000,
                validateStatus: (status) =>
                    status === 200 ||
                    status === 403 ||
                    status === 409 ||
                    status === 503,
            })
            if (response.status === 200) {
                return {
                    kind: 'ready',
                    image: response.data,
                    unlockedUntil: parseDate(
                        response.headers['x-portrait-unlocked-until'],
                    ),
                }
            }
            const body = await readJson(response.data)
            if (response.status === 403 && typeof body.voteUrl === 'string') {
                return { kind: 'locked', voteUrl: body.voteUrl }
            }
            if (response.status === 409) {
                return {
                    kind: 'not_enough',
                    plays: Number(body.plays) || 0,
                    min: Number(body.min) || 0,
                }
            }
            return { kind: 'unavailable' }
        },
    }
}
