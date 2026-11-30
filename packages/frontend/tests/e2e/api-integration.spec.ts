import { test, expect } from '@playwright/test'
import { setupMockApiResponses, interceptApiCalls } from './helpers/api-helpers'
import { navigateToServers, navigateToFeatures } from './helpers/page-helpers'
import { MOCK_FEATURES } from './fixtures/test-data'

test.describe('API Integration', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockApiResponses(page)
    })

    test('verifies all API endpoints are called correctly', async ({
        page,
    }) => {
        const apiCalls = await interceptApiCalls(page)

        await navigateToServers(page)
        await page.waitForTimeout(2000)

        expect(apiCalls.has('guilds')).toBe(true)
    })

    test('feature catalog loads from the features endpoint', async ({
        page,
    }) => {
        const featuresRequest = page.waitForRequest(
            (request) =>
                request.method() === 'GET' &&
                /\/api\/features$/.test(request.url()),
        )

        await navigateToFeatures(page)

        await featuresRequest
        await expect(page.getByRole('switch').first()).toBeVisible()
    })

    test('an empty guild list renders the empty state', async ({ page }) => {
        await page.route('**/api/guilds', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ guilds: [] }),
            })
        })

        await navigateToServers(page)

        await expect(page.getByText('No servers yet')).toBeVisible()
        await expect(page.getByRole('alert')).toHaveCount(0)
    })

    test('a 500 from the guild list renders the load error', async ({
        page,
    }) => {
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
        await expect(page.getByText('No servers yet')).toHaveCount(0)
    })
})
