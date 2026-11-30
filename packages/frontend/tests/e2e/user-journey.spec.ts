import { test, expect } from '@playwright/test'
import { setupMockApiResponses } from './helpers/api-helpers'
import {
    navigateToServers,
    navigateToDashboard,
    navigateToFeatures,
} from './helpers/page-helpers'
import { getFeatureCard } from './helpers/ui-helpers'
import { MOCK_FEATURES, MOCK_GUILDS } from './fixtures/test-data'

test.describe('User Journey', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockApiResponses(page)
    })

    test('complete flow: Servers → Overview → Lyrics', async ({ page }) => {
        await navigateToServers(page)
        await expect(page).toHaveURL(/\/servers/)

        await navigateToDashboard(page)
        const sidebar = page.locator('aside').first()
        await expect(sidebar).toBeVisible({ timeout: 5000 })

        const lyricsLink = page.locator('a:has-text("Lyrics")').first()
        await lyricsLink.click()
        await page.waitForURL(/\/lyrics/, { timeout: 5000 })
    })

    test('selects server and configures features', async ({ page }) => {
        await navigateToDashboard(page)
        await page.waitForTimeout(500)

        await navigateToFeatures(page)
        await page.waitForTimeout(1000)

        await expect(getFeatureCard(page, MOCK_FEATURES[0].name)).toBeVisible()
    })

    test('navigates between pages', async ({ page }) => {
        await navigateToServers(page)
        await expect(page).toHaveURL(/\/servers/)

        await navigateToDashboard(page)
        expect(page.url()).toMatch(/\/overview$/)

        await navigateToFeatures(page)
        await expect(page).toHaveURL(/\/features/)

        const overviewLink = page.locator('a:has-text("Overview")').first()
        await overviewLink.click()
        await page.waitForURL(/\/overview/, { timeout: 5000 })
        expect(page.url()).not.toContain('/features')
    })

    test('state persists across navigation', async ({ page }) => {
        await navigateToDashboard(page)
        await page.waitForTimeout(500)

        await navigateToFeatures(page)
        await page.waitForTimeout(500)

        const sidebar = page.locator('aside').first()
        await expect(sidebar).toBeVisible()
    })

    test('logout and re-login flow', async ({ page }) => {
        await page.route('**/api/auth/logout', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ success: true }),
            })
        })

        await navigateToDashboard(page)

        const logoutButton = page
            .getByRole('button', { name: 'Log out' })
            .first()
        await expect(logoutButton).toBeVisible({ timeout: 5000 })

        await page.route('**/api/auth/status', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ authenticated: false }),
            })
        })

        await logoutButton.click()
        await page.waitForTimeout(2000)

        // Logout lands on the public landing page (or /login), never the dashboard.
        await expect(page.getByRole('button', { name: 'Log out' })).toHaveCount(
            0,
        )
        await expect(page).toHaveURL(/\/($|login)/)
    })

    test('session persistence', async ({ page }) => {
        await navigateToDashboard(page)

        await page.reload()
        await page.waitForLoadState('domcontentloaded')
        await page.waitForTimeout(1000)

        const sidebar = page.locator('aside').first()
        await expect(sidebar).toBeVisible({ timeout: 5000 })
    })

    test('error recovery scenarios', async ({ page }) => {
        await page.route('**/api/guilds', async (route) => {
            await route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ error: 'Internal server error' }),
            })
        })

        await navigateToServers(page)
        await expect(page.getByRole('alert')).toContainText(
            'Unable to load your servers',
        )

        await page.route('**/api/guilds', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ guilds: MOCK_GUILDS }),
            })
        })

        await page.reload()
        await page.waitForLoadState('domcontentloaded')

        await expect(page.getByText(MOCK_GUILDS[0].name).first()).toBeVisible()
        await expect(page.getByRole('alert')).toHaveCount(0)
    })
})
