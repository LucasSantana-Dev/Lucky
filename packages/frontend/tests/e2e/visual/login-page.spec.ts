import { test, expect } from '@playwright/test'

test.describe('Visual Regression - Login Page', () => {
    test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 720 })
    })

    test('Login page screenshot', async ({ page }) => {
        await page.goto('/login')
        await page.waitForLoadState('domcontentloaded')

        await expect(page).toHaveScreenshot('login-page.png', {
            fullPage: true,
            maxDiffPixels: 100,
        })
    })

    test('Login page with error query params', async ({ page }) => {
        await page.goto('/login?error=auth_failed&message=test_error')
        await page.waitForLoadState('domcontentloaded')
        await page.waitForTimeout(500)

        await expect(page).toHaveScreenshot('login-page-error.png', {
            fullPage: true,
            maxDiffPixels: 100,
        })
    })

    test('Login button hover state', async ({ page }) => {
        await page.goto('/login')
        await page.waitForLoadState('domcontentloaded')

        const loginButton = page.getByRole('button', {
            name: /login with discord/i,
        })
        await loginButton.hover()
        await page.waitForTimeout(500)

        await expect(loginButton).toHaveScreenshot('login-button-hover.png', {
            maxDiffPixels: 50,
        })
    })
})
