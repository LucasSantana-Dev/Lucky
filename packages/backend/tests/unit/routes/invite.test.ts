import { describe, test, expect, jest, beforeEach } from '@jest/globals'
import express from 'express'
import request from 'supertest'

const mockInfoLog = jest.fn()
const mockLogAndSwallow = jest.fn()
const mockLogAndWarn = jest.fn()
const mockInviteClickCreate = jest.fn<(arg: unknown) => Promise<unknown>>()
const mockGetPrismaClient = jest.fn(() => ({
    inviteClick: { create: mockInviteClickCreate },
}))

jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => mockInfoLog(...args),
    getPrismaClient: () => mockGetPrismaClient(),
}))

jest.mock('@lucky/shared/utils/error', () => ({
    logAndSwallow: (...args: unknown[]) => mockLogAndSwallow(...args),
    logAndWarn: (...args: unknown[]) => mockLogAndWarn(...args),
}))

jest.mock('../../../src/middleware/rateLimit', () => ({
    apiLimiter: (_req: unknown, _res: unknown, next: () => void) => next(),
}))

import {
    setupInviteRoute,
    referrerHostOf,
    buildShareUrl,
    isLinkCrawler,
} from '../../../src/routes/invite'

function buildApp() {
    const app = express()
    setupInviteRoute(app)
    return app
}

describe('GET /invite', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockInfoLog.mockReset()
        mockInviteClickCreate.mockReset()
        mockInviteClickCreate.mockResolvedValue({})
        mockGetPrismaClient.mockImplementation(() => ({
            inviteClick: { create: mockInviteClickCreate },
        }))
    })

    test('redirects to Discord invite URL', async () => {
        const res = await request(buildApp()).get('/invite')
        expect(res.status).toBe(302)
        expect(res.headers.location).toContain('discord.com/oauth2/authorize')
    })

    test('logs UTM params when present', async () => {
        await request(buildApp()).get(
            '/invite?utm_source=github&utm_medium=readme&utm_campaign=test&utm_content=badge',
        )
        expect(mockInfoLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    utm_source: 'github',
                    utm_medium: 'readme',
                    utm_campaign: 'test',
                    utm_content: 'badge',
                }),
            }),
        )
    })

    test('logs undefined for missing UTM params', async () => {
        await request(buildApp()).get('/invite')
        expect(mockInfoLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: {
                    tracked: true,
                    utm_source: undefined,
                    utm_medium: undefined,
                    utm_campaign: undefined,
                    utm_content: undefined,
                    inAppBrowser: false,
                    crawler: false,
                },
            }),
        )
    })

    test('keeps the first value of a repeated UTM key', async () => {
        await request(buildApp()).get('/invite?utm_source=a&utm_source=b')
        const logged = (
            mockInfoLog.mock.calls[0] as [{ data: { utm_source: unknown } }]
        )[0]
        expect(logged.data.utm_source).toBe('a')
    })

    // Prod 2026-11-13: the discordbotlist page links the listing invite plus
    // its own `&utm_source=discordbotlist.com&utm_medium=bot_page`.
    test('attributes a discordbotlist link that repeats utm_source', async () => {
        const res = await request(buildApp()).get(
            '/invite?utm_source=discordbotlist&utm_medium=directory&utm_campaign=bot-listing&utm_source=discordbotlist.com&utm_medium=bot_page',
        )
        const location = new URL(res.headers.location)
        expect(location.searchParams.get('state')).toMatch(
            /^src\.discordbotlist\.[A-Za-z0-9_-]{12}$/,
        )
    })

    test('still redirects when infoLog throws', async () => {
        mockInfoLog.mockImplementation(() => {
            throw new Error('logging failure')
        })
        const res = await request(buildApp()).get('/invite')
        expect(res.status).toBe(302)
        expect(res.headers.location).toContain('discord.com')
    })

    test('never redirects to a user-supplied URL (no open redirect)', async () => {
        const res = await request(buildApp()).get(
            '/invite?redirect=https://evil.example.com',
        )
        expect(res.headers.location).not.toContain('evil.example.com')
        expect(res.headers.location).toContain('discord.com')
    })

    test('carries the utm_source through the OAuth state', async () => {
        const res = await request(buildApp()).get(
            '/invite?utm_source=discordbotsgg&utm_medium=directory',
        )
        const location = new URL(res.headers.location)
        expect(location.searchParams.get('state')).toMatch(
            /^src\.botsgg\.[A-Za-z0-9_-]{12}$/,
        )
        expect(location.searchParams.get('response_type')).toBe('code')
        expect(location.searchParams.get('redirect_uri')).toContain(
            '/api/auth/callback',
        )
    })

    test('stores sources off the allowlist as unknown', async () => {
        const res = await request(buildApp()).get('/invite?utm_source=<script>')
        const location = new URL(res.headers.location)
        expect(location.searchParams.get('state')).toMatch(
            /^src\.unknown\.[A-Za-z0-9_-]{12}$/,
        )
    })

    // Roadmap 6/12: 52 clicks and 15 joins could not be tied together.
    test('carries the click id in the state, matching the stored row without logging it', async () => {
        const res = await request(buildApp()).get('/invite?utm_source=topgg')
        const state = new URL(res.headers.location).searchParams.get('state')
        const clickId = state?.split('.')[2]
        const row = mockInviteClickCreate.mock.calls[0][0] as {
            data: { id: string }
        }
        const logged = (
            mockInfoLog.mock.calls[0] as [{ data: { clickId: string } }]
        )[0]
        expect(clickId).toBeTruthy()
        expect(row.data.id).toBe(clickId)
        expect(logged.data).not.toHaveProperty('clickId')
    })

    describe('invite_clicks (#2395)', () => {
        test('records the UTM fields and the referrer host', async () => {
            await request(buildApp())
                .get(
                    '/invite?utm_source=topgg&utm_medium=directory&utm_campaign=listing&utm_content=button',
                )
                .set('Referer', 'https://top.gg/bot/123?ref=abc')
            expect(mockInviteClickCreate).toHaveBeenCalledWith({
                data: {
                    id: expect.any(String),
                    attemptVersion: 1,
                    utmSource: 'topgg',
                    utmMedium: 'directory',
                    utmCampaign: 'listing',
                    utmContent: 'button',
                    referrerHost: 'top.gg',
                },
            })
        })

        test('stores nulls when nothing is known', async () => {
            await request(buildApp()).get('/invite')
            expect(mockInviteClickCreate).toHaveBeenCalledWith({
                data: {
                    id: expect.any(String),
                    attemptVersion: 1,
                    utmSource: null,
                    utmMedium: null,
                    utmCampaign: null,
                    utmContent: null,
                    referrerHost: null,
                },
            })
        })

        test('caps long values at 100 characters', async () => {
            await request(buildApp()).get(
                `/invite?utm_campaign=${'x'.repeat(500)}`,
            )
            const arg = mockInviteClickCreate.mock.calls[0][0] as {
                data: { utmCampaign: string }
            }
            expect(arg.data.utmCampaign).toHaveLength(100)
        })

        test('a stalled insert cannot leave a claimable state or block OAuth', async () => {
            mockInviteClickCreate.mockReturnValueOnce(new Promise(() => {}))
            const res = await request(buildApp()).get(
                '/invite?utm_source=github',
            )
            expect(
                new URL(res.headers.location).searchParams.get('state'),
            ).toBe('src.github.untracked')
        })

        test('still redirects when the insert rejects', async () => {
            mockInviteClickCreate.mockRejectedValue(new Error('db down'))
            const res = await request(buildApp()).get(
                '/invite?utm_source=topgg',
            )
            expect(res.status).toBe(302)
            await new Promise((resolve) => setImmediate(resolve))
            expect(mockLogAndWarn).toHaveBeenCalledWith(
                expect.any(Error),
                'invite.recordClick',
            )
        })

        test('a throwing logger never escapes the route', async () => {
            mockInviteClickCreate.mockRejectedValue(new Error('db down'))
            mockLogAndWarn.mockImplementation(() => {
                throw new Error('sink down')
            })
            const res = await request(buildApp()).get('/invite')
            await new Promise((resolve) => setImmediate(resolve))
            expect(res.status).toBe(302)
            expect(mockLogAndWarn).toHaveBeenCalled()
            mockLogAndWarn.mockReset()
        })

        test('still redirects when the client cannot be created', async () => {
            mockGetPrismaClient.mockImplementation(() => {
                throw new Error('no client')
            })
            const res = await request(buildApp()).get('/invite')
            expect(res.status).toBe(302)
            expect(res.headers.location).toContain('discord.com')
            expect(mockLogAndWarn).toHaveBeenCalledWith(
                expect.any(Error),
                'invite.recordClick',
            )
        })
    })
})

describe('referrerHostOf', () => {
    test('keeps only the host', () => {
        expect(
            referrerHostOf('https://discordbotlist.com/bots/lucky?x=1'),
        ).toBe('discordbotlist.com')
    })

    test('returns null for a missing or malformed referer', () => {
        expect(referrerHostOf(undefined)).toBeNull()
        expect(referrerHostOf('not a url')).toBeNull()
    })
})

const INSTAGRAM_IOS_UA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 300.0.0.0'
const FACEBOOK_ANDROID_UA =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/450.0.0.0;]'

describe('GET /invite from the Meta in-app browser', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockInviteClickCreate.mockResolvedValue({})
        mockGetPrismaClient.mockImplementation(() => ({
            inviteClick: { create: mockInviteClickCreate },
        }))
    })

    test('serves the bridge page instead of redirecting', async () => {
        const res = await request(buildApp())
            .get('/invite?utm_source=meta&utm_campaign=br')
            .set('User-Agent', INSTAGRAM_IOS_UA)
        expect(res.status).toBe(200)
        expect(res.headers['content-type']).toContain('text/html')
        expect(res.headers['cache-control']).toBe('no-store')
        expect(res.text).toContain('lang="pt-BR"')
        expect(res.text).toContain('href="https://discord.com/oauth2/authorize')
        expect(res.text).toContain('Abrir no navegador')
        expect(res.text).not.toContain('<script')
    })

    test('still records the click and flags the in-app browser', async () => {
        await request(buildApp())
            .get('/invite?utm_source=meta&utm_campaign=es')
            .set('User-Agent', INSTAGRAM_IOS_UA)
        expect(mockInviteClickCreate).toHaveBeenCalledTimes(1)
        expect(mockInfoLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ inAppBrowser: true }),
            }),
        )
    })

    test('uses an Android intent and the ad language on Android', async () => {
        const res = await request(buildApp())
            .get('/invite?utm_source=meta&utm_campaign=es')
            .set('User-Agent', FACEBOOK_ANDROID_UA)
        expect(res.text).toContain('lang="es"')
        expect(res.text).toContain(
            'href="intent://discord.com/oauth2/authorize',
        )
        expect(res.text).toContain('#Intent;scheme=https;end')
        expect(res.text).not.toContain('Abrir en el navegador')
    })

    test('offers a share link tagged as share', async () => {
        const res = await request(buildApp())
            .get('/invite?utm_source=meta&utm_campaign=br')
            .set('User-Agent', INSTAGRAM_IOS_UA)
        expect(res.text).toContain(
            '/invite?utm_source=meta&amp;utm_medium=share&amp;utm_campaign=br',
        )
    })

    test('regular browsers keep the redirect', async () => {
        const res = await request(buildApp())
            .get('/invite?utm_source=meta')
            .set('User-Agent', 'Mozilla/5.0 (Macintosh) Safari/605.1.15')
        expect(res.status).toBe(302)
    })
})

describe('link crawlers', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        mockInviteClickCreate.mockResolvedValue({})
    })

    // Prod 2026-12-18: Meta opened the ad URL ~100 times on each save or
    // publish, and the panel showed 340 meta clicks before the ads ran.
    test('does not record a click from the Meta crawler', async () => {
        const res = await request(buildApp())
            .get('/invite?utm_source=meta&utm_campaign=br')
            .set(
                'User-Agent',
                'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
            )
        expect(res.status).toBe(302)
        expect(mockInviteClickCreate).not.toHaveBeenCalled()
        expect(mockInfoLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ crawler: true }),
            }),
        )
    })

    test('flags crawler user agents only', () => {
        expect(isLinkCrawler('meta-externalagent/1.1')).toBe(true)
        expect(isLinkCrawler('Mozilla/5.0 (compatible; Discordbot/2.0)')).toBe(
            true,
        )
        expect(isLinkCrawler('Mozilla/5.0 (iPhone) Instagram 300.0')).toBe(
            false,
        )
        expect(isLinkCrawler(undefined)).toBe(false)
    })
})

describe('buildShareUrl', () => {
    test('keeps the callback origin and caps the campaign', () => {
        const url = new URL(
            buildShareUrl(
                'https://lucky.example/api/auth/callback',
                'x'.repeat(300),
            ),
        )
        expect(url.origin).toBe('https://lucky.example')
        expect(url.searchParams.get('utm_medium')).toBe('share')
        expect(url.searchParams.get('utm_campaign')).toHaveLength(100)
    })

    test('omits the campaign when absent', () => {
        const url = new URL(
            buildShareUrl('https://lucky.example/api/auth/callback', undefined),
        )
        expect(url.searchParams.has('utm_campaign')).toBe(false)
    })
})
