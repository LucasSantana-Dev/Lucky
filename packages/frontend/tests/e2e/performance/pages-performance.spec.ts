import { test, expect } from '@playwright/test'
import { setupMockApiResponses } from '../helpers/api-helpers'
import {
    navigateToServers,
    navigateToDashboard,
    navigateToFeatures,
} from '../helpers/page-helpers'
import { MOCK_FEATURES } from '../fixtures/test-data'

test.describe('Page Performance', () => {
    test.beforeEach(async ({ page }) => {
        await setupMockApiResponses(page)
    })

    test('servers page load time', async ({ page }) => {
        const startTime = Date.now()

        await navigateToServers(page)
        await page.waitForLoadState('domcontentloaded')

        const endTime = Date.now()
        const loadTime = endTime - startTime

        expect(loadTime).toBeLessThan(3000)
    })

    test('dashboard page load time', async ({ page }) => {
        const startTime = Date.now()

        await navigateToDashboard(page)
        await page.waitForLoadState('domcontentloaded')

        const endTime = Date.now()
        const loadTime = endTime - startTime

        expect(loadTime).toBeLessThan(3000)
    })

    test('features page load time', async ({ page }) => {
        const startTime = Date.now()

        await navigateToFeatures(page)
        await page.waitForLoadState('domcontentloaded')

        const endTime = Date.now()
        const loadTime = endTime - startTime

        expect(loadTime).toBeLessThan(3000)
    })

    test('navigation performance', async ({ page }) => {
        await navigateToServers(page)

        const startTime = Date.now()

        const dashboardLink = page.locator('a:has-text("Dashboard")').first()
        await dashboardLink.click()
        await page.waitForTimeout(1000)

        const endTime = Date.now()
        const navTime = endTime - startTime

        expect(navTime).toBeLessThan(3000)
    })

    test('API response time', async ({ page }) => {
        const startTime = Date.now()

        await navigateToServers(page)

        const endTime = Date.now()
        const responseTime = endTime - startTime

        expect(responseTime).toBeLessThan(5000)
    })

    test('rendering performance', async ({ page }) => {
        await page.goto('/servers')

        const startTime = Date.now()
        await page.waitForLoadState('domcontentloaded')
        const endTime = Date.now()

        const renderTime = endTime - startTime
        expect(renderTime).toBeLessThan(3000)
    })
})
