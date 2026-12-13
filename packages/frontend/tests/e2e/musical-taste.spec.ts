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
            page.getByRole('radio', { name: 'Like Radiohead' }),
        ).toBeVisible()
        await expect(
            page.getByRole('heading', { name: 'Most played' }),
        ).toBeVisible()
        await expect(page.getByText(/You don't want to hear/)).toBeVisible()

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
        const liked = page.getByRole('region', { name: 'Artists you like' })
        await expect(liked.getByText('Mitski')).toHaveCount(1)
        // The page stays where the like was made. From lg up the shell is
        // one screen tall and <main> scrolls, not the window.
        expect(
            await page.evaluate(
                () =>
                    window.scrollY +
                    (document.getElementById('lucky-main-content')
                        ?.scrollTop ?? 0),
            ),
        ).toBeGreaterThan(0)
    })

    test('"Edit" removes a liked artist in one tap', async ({ page }) => {
        const saves: unknown[] = []
        await setupMockApiResponses(page)
        await mockTaste(page, saves)
        await page.addInitScript((guild) => {
            localStorage.setItem('selectedGuild', guild)
            localStorage.setItem('lucky-language', 'en')
        }, GUILD_STORAGE)
        await page.goto('/music/artists')

        const liked = page.getByRole('region', { name: 'Artists you like' })
        await liked.getByRole('button', { name: 'Edit' }).click()
        await liked
            .getByRole('button', { name: 'Remove Radiohead from your likes' })
            .click()
        await expect(
            liked.getByRole('button', {
                name: 'Remove Radiohead from your likes',
            }),
        ).toHaveCount(0)
        await expect(
            liked.getByRole('button', {
                name: 'Remove Kendrick Lamar from your likes',
            }),
        ).toBeVisible()
    })
})
