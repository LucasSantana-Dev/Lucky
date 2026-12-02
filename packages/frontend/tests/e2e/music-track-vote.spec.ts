import { test, expect } from '@playwright/test'
import { setupMockApiResponses } from './helpers/api-helpers'
import { GUILD_STORAGE } from './helpers/music-state'

const AUTOPLAY_PICK = {
    id: 'track-autoplay-1',
    title: 'Pressure to Party',
    author: 'Julia Jacklin',
    url: 'https://example.com/track',
    duration: 191,
    durationFormatted: '3:11',
    source: 'youtube',
    recommendationReason: 'similar artist',
    recommendationWhy: { kind: 'likedArtist', artist: 'Julia Jacklin' },
}

test.describe('Music page: rating the song that plays', () => {
    test('likes an autoplay pick and offers more of its artist', async ({
        page,
    }) => {
        await setupMockApiResponses(page)
        await page.route('**/api/guilds/*/music/state**', (route) =>
            route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    guildId: '111111111111111111',
                    isPlaying: true,
                    isPaused: false,
                    currentTrack: AUTOPLAY_PICK,
                    tracks: [],
                    volume: 80,
                    repeatMode: 'autoplay',
                    shuffled: false,
                    position: 42,
                    voiceChannelId: null,
                    voiceChannelName: null,
                    timestamp: Date.now(),
                }),
            }),
        )
        const puts: unknown[] = []
        await page.route('**/api/guilds/*/music/tracks/*/vote', (route) => {
            const request = route.request()
            if (request.method() === 'PUT') {
                const body = request.postDataJSON() as { vote: string | null }
                puts.push(body)
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        success: true,
                        data: { vote: body.vote, artist: 'Julia Jacklin' },
                    }),
                })
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    success: true,
                    data: { vote: null, artist: 'Julia Jacklin' },
                }),
            })
        })
        await page.addInitScript((guild) => {
            localStorage.setItem('selectedGuild', guild)
        }, GUILD_STORAGE)

        await page.goto('/music')

        const like = page.getByRole('button', {
            name: 'Like this song',
            exact: true,
        })
        await expect(like).toBeVisible({ timeout: 5000 })
        await expect(like).toHaveAttribute('aria-pressed', 'false')

        await like.click()

        await expect(like).toHaveAttribute('aria-pressed', 'true')
        await expect.poll(() => puts[0]).toEqual({ vote: 'like' })
        const moreOf = page.getByRole('button', {
            name: 'More of Julia Jacklin',
        })
        await expect(moreOf).toBeVisible()

        await moreOf.click()

        await expect.poll(() => puts[1]).toEqual({ vote: 'like', artist: true })
    })
})
