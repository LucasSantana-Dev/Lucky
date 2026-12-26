import { test, expect, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { setupMockApiResponses } from './helpers/api-helpers'
import { MOCK_DISCORD_USER } from './fixtures/test-data'
import {
    adminAcquisition,
    adminCommands,
    adminFlagCatalog,
    adminFlagStates,
    adminOperations,
    adminOverview,
    adminServerDetail,
    adminServers,
    adminSupportList,
    adminSystem,
} from './fixtures/admin-data'

/**
 * Admin panel, end to end against mocked /api/admin/* (pt-BR UI). Each test
 * also saves a full-page screenshot for review to SHOTS_DIR when it is set
 * (ADMIN_SHOTS_DIR=/path npx playwright test admin-panel).
 */
const SHOTS_DIR = process.env.ADMIN_SHOTS_DIR
// Machines with only the full Chromium build (no headless shell) can point
// at it: PW_CHROMIUM_PATH=/path/to/chrome.
if (process.env.PW_CHROMIUM_PATH) {
    test.use({
        launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH },
        // The project records video, which needs Playwright's own ffmpeg.
        contextOptions: {},
        video: 'off',
    })
}
const NOW = Date.now()

type Role = 'developer' | 'maintainer' | 'support'

async function json(
    route: Parameters<Parameters<Page['route']>[1]>[0],
    body: unknown,
) {
    await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
    })
}

async function mockAdmin(page: Page, role: Role) {
    // Anything not mocked below answers 404 instead of hitting a backend.
    await page.route('**/api/**', (route) =>
        route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: '{}',
        }),
    )
    await setupMockApiResponses(page)
    await page.route('**/api/auth/status', (route) =>
        json(route, {
            authenticated: true,
            user: { ...MOCK_DISCORD_USER, isDeveloper: role === 'developer' },
            adminRole: role,
        }),
    )
    await page.route('**/api/admin/**', (route) => {
        const url = new URL(route.request().url())
        const period = url.searchParams.get('period') ?? '7d'
        const scope = url.searchParams.get('scope') ?? 'external'
        const path = url.pathname.replace(/^.*\/api\/admin/, '')
        const detail = path.match(/^\/servers\/([^/]+)$/)
        if (path === '/overview')
            return json(route, adminOverview(NOW, period, scope))
        if (path === '/servers')
            return json(route, {
                ...adminOverview(NOW, period, scope),
                servers: adminServers(NOW, scope),
            })
        if (detail) {
            const body = adminServerDetail(NOW, detail[1], period, scope)
            return body
                ? json(route, body)
                : route.fulfill({ status: 404, body: '{}' })
        }
        if (path === '/commands')
            return json(route, adminCommands(NOW, period, scope))
        if (path === '/acquisition')
            return json(route, adminAcquisition(NOW, period, scope))
        if (path === '/system') return json(route, adminSystem(NOW))
        if (path === '/operations') return json(route, adminOperations(NOW))
        if (path === '/support') return json(route, adminSupportList(NOW))
        return route.fulfill({ status: 404, body: '{}' })
    })
    await page.route('**/api/features', (route) =>
        json(route, adminFlagCatalog()),
    )
    await page.route('**/api/toggles/global', (route) =>
        json(route, adminFlagStates()),
    )
    await page.addInitScript(() => {
        localStorage.setItem('lucky-language', 'pt-BR')
    })
}

async function shot(page: Page, name: string) {
    if (!SHOTS_DIR) return
    mkdirSync(SHOTS_DIR, { recursive: true })
    // Let fonts settle so the capture matches what a person sees.
    await page.evaluate(() => document.fonts.ready)
    // No leftover focus ring or open tooltip in the capture.
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur())
    await page.mouse.move(0, 0)
    await page.screenshot({ path: `${SHOTS_DIR}/${name}`, fullPage: true })
}

test.describe('Admin panel', () => {
    test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })

    for (const role of ['developer', 'support', 'maintainer'] as const) {
        test(
            'inbox: ' + role + ' permissions and status persistence',
            async ({ page }) => {
                await mockAdmin(page, role)
                const report = { ...adminSupportList(NOW)[0], revision: 0 }
                const writes: unknown[] = []
                await page.route('**/api/admin/support**', (route) => {
                    const req = route.request()
                    const url = new URL(req.url())
                    if (
                        url.pathname.endsWith('/rep_1/status') &&
                        req.method() === 'PATCH'
                    ) {
                        const body = req.postDataJSON()
                        writes.push(body)
                        if (body.expectedRevision === 3) {
                            // Another tab read and reopened the same report.
                            report.revision += 2
                            return route.fulfill({
                                status: 409,
                                json: { error: 'Conflict' },
                            })
                        }
                        report.status = body.status
                        report.revision++
                        return route.fulfill({ status: 204 })
                    }
                    if (url.pathname.endsWith('/rep_1'))
                        return json(route, { ...report, hasImage: false })
                    const filter = url.searchParams.get('status')
                    return json(
                        route,
                        !filter || filter === report.status ? [report] : [],
                    )
                })
                await page.goto('/admin/support')
                await page.getByText(report.context).click()
                await expect(page.getByText(report.context)).toHaveCount(2)
                const read = page.getByRole('button', {
                    name: 'Marcar como lido',
                })
                expect(writes).toEqual([])
                if (role !== 'developer') {
                    await expect(read).toHaveCount(0)
                    await expect(
                        page.getByRole('button', {
                            name: 'Resolver',
                            exact: true,
                        }),
                    ).toHaveCount(0)
                    return
                }
                await read.click()
                await expect(
                    page.getByText('Lido', { exact: true }),
                ).toHaveCount(3)
                await page
                    .getByRole('button', { name: 'Resolver', exact: true })
                    .click()
                await expect(
                    page.getByText('Resolvido', { exact: true }),
                ).toHaveCount(3)
                await page.getByRole('button', { name: 'Reabrir' }).click()
                await expect(
                    page.getByText('Novo', { exact: true }),
                ).toHaveCount(3)
                expect(writes).toEqual([
                    {
                        expectedRevision: 0,
                        expectedStatus: 'new',
                        status: 'read',
                    },
                    {
                        expectedRevision: 1,
                        expectedStatus: 'read',
                        status: 'resolved',
                    },
                    {
                        expectedRevision: 2,
                        expectedStatus: 'resolved',
                        status: 'new',
                    },
                ])
                await read.click()
                await expect(
                    page
                        .getByRole('alert')
                        .filter({ hasText: 'Este relato mudou' }),
                ).toBeVisible()
                await expect(
                    page.getByText('Novo', { exact: true }),
                ).toHaveCount(3)
                expect(writes).toHaveLength(4)
                await read.click()
                await expect(
                    page.getByText('Lido', { exact: true }),
                ).toHaveCount(3)
                expect(writes[4]).toEqual({
                    expectedRevision: 5,
                    expectedStatus: 'new',
                    status: 'read',
                })
            },
        )
    }

    test('overview: KPIs with legends, health links and live strip', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin')
        await expect(page).toHaveURL(/\/admin\/overview$/)
        await expect(
            page.getByRole('heading', { name: 'Visão geral', level: 2 }),
        ).toBeVisible()
        await expect(page.locator('[data-metric]')).toHaveCount(13)
        await expect(
            page.locator('[data-metric="activeServers"]'),
        ).toContainText('Inclui autoplay e comandos negados')
        await expect(
            page.locator('[data-metric="requestedPlays"]'),
        ).toContainText('Faixas sem autoplay')
        await expect(
            page.locator('[data-metric="activeServers"] [data-tone]'),
        ).toHaveAttribute('data-tone', 'neutral')
        // External only by default: 5 of the 6 sessions.
        await expect(page.getByTestId('live-strip')).toContainText(
            '5 sessões agora',
        )

        // Every KPI explains itself on keyboard focus.
        const p95Hint = page
            .locator('[data-metric="commandP95Ms"]')
            .getByRole('button', { name: /^O que é/ })
        await page
            .locator('[data-metric="commandErrorRate"]')
            .getByRole('button', { name: /^O que é/ })
            .focus()
        await p95Hint.scrollIntoViewIfNeeded()
        await page.keyboard.press('Tab')
        await expect(p95Hint).toBeFocused()
        await expect(page.getByRole('tooltip')).toContainText(
            '95 de cada 100 comandos',
        )
        await page.keyboard.press('Escape')
        await page.mouse.move(0, 0)
        await shot(page, '01-overview.png')

        await page.getByRole('link', { name: /Em risco\s*5/ }).click()
        await expect(page).toHaveURL(/\/admin\/servers\?health=at_risk$/)
        await expect(page.getByRole('table').getByRole('row')).toHaveCount(6)
    })

    test('servers: filter, sort, search and open a server', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/servers?period=30d')
        const table = page.getByRole('table')
        await expect(table.getByRole('row')).toHaveCount(26)
        await expect(page.getByText('40 de 40 linhas')).toBeVisible()

        await page.getByRole('button', { name: 'Ativo', exact: true }).click()
        await expect(page.getByText('12 de 40 linhas')).toBeVisible()
        await expect(page).toHaveURL(/health=active/)

        const header = table.getByRole('columnheader', {
            name: /Músicas tocadas/,
        })
        await header.getByRole('button', { name: /^Músicas tocadas/ }).click()
        await expect(header).toHaveAttribute('aria-sort', 'ascending')
        const first = await table
            .getByRole('row')
            .nth(1)
            .locator('td')
            .nth(2)
            .innerText()
        await header.getByRole('button', { name: /^Músicas tocadas/ }).click()
        await expect(header).toHaveAttribute('aria-sort', 'descending')
        const top = await table
            .getByRole('row')
            .nth(1)
            .locator('td')
            .nth(2)
            .innerText()
        expect(Number(top.replace(/\D/g, ''))).toBeGreaterThan(
            Number(first.replace(/\D/g, '')),
        )

        await page.getByRole('button', { name: 'Ativo', exact: true }).click()
        await page.getByRole('searchbox').fill('Família')
        await expect(table.getByRole('row')).toHaveCount(2)
        await page.getByRole('searchbox').fill('')
        await page.mouse.move(0, 0)
        await shot(page, '02-servers.png')

        await table.getByRole('link', { name: 'Resenha dos Amigos' }).click()
        await expect(page).toHaveURL(/\/admin\/servers\/\d+\?period=30d$/)
        await expect(
            page.getByRole('heading', { name: 'Resenha dos Amigos' }),
        ).toBeVisible()
    })

    test('the admin sidebar replaces the main one, with a way back', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/servers')
        await expect(
            page.getByRole('navigation', { name: 'Navegação principal' }),
        ).toHaveCount(0)
        const nav = page.getByRole('navigation', { name: 'Seções do admin' })
        await expect(nav.getByRole('link')).toHaveCount(8)
        await page.getByRole('link', { name: 'Voltar ao painel' }).click()
        await expect(page).not.toHaveURL(/\/admin/)
        await expect(
            page.getByRole('navigation', { name: 'Navegação principal' }),
        ).toBeVisible()
    })

    for (const width of [1280, 1024]) {
        test(`tables fit without sideways scroll at ${width}px`, async ({
            page,
        }) => {
            await page.setViewportSize({ width, height: 800 })
            await mockAdmin(page, 'developer')
            for (const path of [
                '/admin/servers',
                '/admin/commands',
                `/admin/servers/${adminServers(NOW)[0].guildId}`,
            ]) {
                await page.goto(path)
                const table = page.getByRole('table').first()
                await expect(table.getByRole('row').nth(1)).toBeVisible()
                const overflow = await table.evaluate((el) => {
                    const frame = el.parentElement as HTMLElement
                    return frame.scrollWidth - frame.clientWidth
                })
                expect(overflow, path).toBeLessThanOrEqual(0)
            }
        })
    }

    test('the Columns menu brings back a hidden column and remembers it', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1280, height: 800 })
        await mockAdmin(page, 'developer')
        await page.goto('/admin/servers')
        const table = page.getByRole('table')
        const joined = table.getByRole('columnheader', {
            name: /Adicionado em/,
        })
        await expect(joined).toHaveCount(0)
        await page.getByRole('button', { name: 'Colunas' }).click()
        await page.getByRole('checkbox', { name: 'Adicionado em' }).check()
        await expect(joined).toHaveCount(1)
        await page.reload()
        await expect(joined).toHaveCount(1)
    })

    test('servers: all servers adds the internal ones', async ({ page }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/servers')
        await expect(page.getByText('40 de 40 linhas')).toBeVisible()
        await expect(page.getByText('Palácio do Loló')).toHaveCount(0)
        await page.getByRole('switch', { name: 'Só externos' }).click()
        await expect(page).toHaveURL(/scope=all/)
        await expect(page.getByText('42 de 42 linhas')).toBeVisible()
        await page.getByRole('searchbox').fill('Loló')
        await expect(
            page
                .getByRole('table')
                .getByRole('link', { name: 'Palácio do Loló' }),
        ).toBeVisible()
    })

    test('server detail: header, top tracks, requesters, settings', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        const server = adminServers(NOW)[0]
        await page.goto(`/admin/servers/${server.guildId}`)
        await expect(
            page.getByRole('heading', { name: server.name }),
        ).toBeVisible()
        await expect(
            page.getByText('Evidências · Chitãozinho & Xororó'),
        ).toBeVisible()
        await expect(page.getByText('284771931045380096')).toBeVisible()
        await expect(page.getByText('voteSkipThreshold')).toBeVisible()
        await expect(
            page.getByText('O bot reiniciou (atualização)'),
        ).toBeVisible()
        await shot(page, '03-server-detail.png')
        await page.getByRole('link', { name: 'Voltar para servidores' }).click()
        await expect(page).toHaveURL(/\/admin\/servers$/)
    })

    test('commands: sort by error rate and only failures', async ({ page }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/commands')
        const main = page.getByRole('table').first()
        await expect(main.getByRole('row')).toHaveCount(21)
        const onlyErrors = page.getByRole('checkbox', {
            name: 'Só comandos com falhas',
        })
        await onlyErrors.click()
        await expect(onlyErrors).toBeChecked()
        await expect(page).toHaveURL(/errors=1/)
        const rows = await main.getByRole('row').count()
        expect(rows).toBeLessThan(21)
        await main.getByRole('button', { name: /^Taxa de erro/ }).click()
        await expect(
            main.getByRole('columnheader', { name: /Taxa de erro/ }),
        ).toHaveAttribute('aria-sort', 'descending')
        await onlyErrors.click()
        await expect(onlyErrors).not.toBeChecked()
        await main.getByRole('button', { name: /^Comandos usados/ }).click()
        await shot(page, '04-commands.png')
    })

    test('acquisition: unrelated clicks and joins are independent counts', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        const joins = [12, 10, 8].map((hours) => NOW - hours * 3600000)
        const clicks = [3, 2, 1].map((hours) => NOW - hours * 3600000)
        await page.route('**/api/admin/acquisition**', (route) =>
            json(route, {
                ...adminAcquisition(NOW, '24h', 'external'),
                funnel: {
                    clicks: clicks.length,
                    joins: joins.length,
                    firstPlay: 1,
                    returned: 0,
                },
                sources: [
                    { source: 'landing', clicks: 0, joins: 2, firstPlay: 1 },
                    { source: 'topgg', clicks: 2, joins: 1, firstPlay: 0 },
                    { source: 'direct', clicks: 1, joins: 0, firstPlay: 0 },
                ],
            }),
        )
        await page.goto('/admin/acquisition?period=24h')
        await expect(page.getByText('landing', { exact: true })).toBeVisible()
        await expect(page.getByText(/da etapa anterior/)).toHaveCount(0)
        await expect(page.locator('[data-count="joins"] dd')).toHaveText('3')
        await expect(
            page.getByText(/Os cliques não estão vinculados/),
        ).toBeVisible()
        await expect(page.getByText('A fila acabou')).toBeVisible()
        await shot(page, '05-acquisition.png')
    })

    test('system: probe scope and empty Sentry issues', async ({ page }) => {
        await mockAdmin(page, 'developer')
        const data = adminSystem(NOW)
        await page.route('**/api/admin/system**', (route) =>
            json(route, {
                ...data,
                checks: data.checks.filter((c) =>
                    ['postgres', 'redis', 'live_snapshot'].includes(c.name),
                ),
            }),
        )
        await page.goto('/admin/system')
        await expect(
            page.getByText('3 de 3 verificações passaram'),
        ).toBeVisible()
        await page.route('**/api/admin/operations**', (route) =>
            json(route, {
                ...adminOperations(NOW),
                errors: { source: 'sentry', available: true, issues: [] },
            }),
        )
        await page.goto('/admin/live')
        await expect(
            page.getByText(
                'Nenhuma issue aberta no Sentry foi vista nas últimas 24 h.',
            ),
        ).toBeVisible()
        await expect(page.getByText(/falhas de comandos/)).toBeVisible()
    })

    test('system: checks and backend facts', async ({ page }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/system')
        await expect(page.getByText('1 falhando')).toBeVisible()
        await expect(page.getByText('node eu-1 unreachable')).toBeVisible()
        await expect(page.getByText('3 d 7 h')).toBeVisible()
        await shot(page, '06-system.png')
    })

    test('live: sessions with filters and sort; old link redirects', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/operations')
        await expect(page).toHaveURL(/\/admin\/live$/)
        await expect(page.getByText('Agora: Evidências')).toBeVisible()
        await page.getByLabel('Servidores').selectOption('internal')
        await expect(
            page.locator('main li').filter({ hasText: 'Agora:' }),
        ).toHaveCount(1)
        await page.getByLabel('Servidores').selectOption('all')
        await page.getByLabel('Ordenar por').selectOption('tracks')
        await shot(page, '07-live.png')
    })

    test('support sees a read-only subset and is blocked from system', async ({
        page,
    }) => {
        await mockAdmin(page, 'support')
        await page.goto('/admin/overview')
        await expect(page.getByTestId('admin-readonly-badge')).toHaveText(
            'Suporte (somente leitura)',
        )
        const nav = page.getByRole('navigation', { name: 'Seções do admin' })
        await expect(nav.getByRole('link')).toHaveText([
            'Visão geral',
            'Ao vivo',
            'Servidores',
            'Suporte',
        ])
        await expect(page.getByText('Comandos falhando')).toHaveCount(0)
        await expect(page.locator('[data-metric]')).toHaveCount(13)
        await shot(page, '09-support-overview.png')
        await page.goto('/admin/system')
        await expect(
            page.getByRole('heading', { name: 'Acesso negado' }),
        ).toBeVisible()
    })

    test('developer sees the flags grouped by kind', async ({ page }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/flags')
        await expect(
            page.getByRole('heading', { name: 'Flags globais' }),
        ).toBeVisible()
        await expect(page.getByRole('heading', { level: 3 })).toHaveText([
            'Música',
            'Integrações',
            'Moderação',
            'Comunidade',
        ])
        await expect(page.getByTestId('flags-summary')).toHaveText(
            '14 de 16 ligadas · 1 mudada no painel',
        )
        await expect(page.getByTestId('flag-LYRICS')).toContainText(
            'Mudada no painel (padrão: Desligado)',
        )
        await expect(page.getByTestId('flag-RSS_BRIDGE')).toContainText(
            'Vale por completo depois de reiniciar o bot',
        )
        await expect(
            page.getByRole('switch', { name: 'Ligar ou desligar Last.fm' }),
        ).toBeEnabled()
        await shot(page, '13-developer-flags.png')
    })

    test('maintainer sees flags read only', async ({ page }) => {
        await mockAdmin(page, 'maintainer')
        await page.goto('/admin/flags')
        await expect(page.getByTestId('admin-readonly-badge')).toHaveText(
            'Maintainer (somente leitura)',
        )
        await expect(page.getByTestId('flags-readonly')).toContainText(
            'só desenvolvedores alteram',
        )
        await shot(page, '10-maintainer-flags.png')
    })
})

test.describe('Admin panel on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })

    test('the admin sidebar opens as a drawer and rows become cards', async ({
        page,
    }) => {
        await mockAdmin(page, 'developer')
        await page.goto('/admin/servers')
        await expect(page.getByTestId('data-card')).toHaveCount(25)
        await expect(page.getByRole('table')).toHaveCount(0)
        const nav = page.getByRole('navigation', { name: 'Seções do admin' })
        await expect(nav).toHaveCount(0)
        await shot(page, '08-mobile-servers.png')

        await page.getByRole('button', { name: 'Abrir o menu' }).click()
        await expect(
            nav.getByRole('link', { name: 'Servidores' }),
        ).toHaveAttribute('aria-current', 'page')
        await expect(
            page.getByRole('link', { name: 'Voltar ao painel' }),
        ).toBeVisible()
        await nav.getByRole('link', { name: 'Comandos' }).click()
        await expect(page).toHaveURL(/\/admin\/commands$/)
        // Moving to another page closes the drawer.
        await expect(nav).toHaveCount(0)
    })
})
