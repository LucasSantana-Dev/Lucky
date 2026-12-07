import { test, expect } from '@playwright/test'
import { setupMockApiResponses } from './helpers/api-helpers'
import { GUILD_STORAGE } from './helpers/music-state'
import { mockTaste } from './helpers/taste-mocks'

test.describe('Musical taste page', () => {
    test('shows shelves and saves a like at once', async ({ page }) => {
        const saves: unknown[] = []
        await setupMockApiResponses(page)
        await mockTaste(page, saves)
        await page.addInitScript((guild) => {
            localStorage.setItem('selectedGuild', guild)
            localStorage.setItem('lucky-language', 'en')
        }, GUILD_STORAGE)

        await page.goto('/music/artists')

        await expect(
            page.getByRole('heading', { name: 'Artists you like' }),
        ).toBeVisible({ timeout: 10_000 })
        await expect(
            page.getByRole('heading', { name: 'Radiohead' }),
        ).toBeVisible()
        await expect(
            page.getByRole('heading', { name: 'Most played' }),
        ).toBeVisible()
        await expect(
            page.getByRole('heading', { name: /Don't recommend/ }),
        ).toBeVisible()

        const like = page.getByRole('button', { name: 'Like Mitski' })
        await like.scrollIntoViewIfNeeded()
        await like.click()

        await expect
            .poll(() => saves[0])
            .toMatchObject({
                items: [{ artistName: 'Mitski', preference: 'prefer' }],
            })
        const discover = page.getByRole('region', {
            name: 'Artists to discover',
        })
        await expect(
            discover.getByRole('button', { name: 'Remove like from Mitski' }),
        ).toHaveAttribute('aria-pressed', 'true')
        await expect(
            page.getByRole('heading', { name: 'Mitski' }),
        ).toBeVisible()
    })
})
