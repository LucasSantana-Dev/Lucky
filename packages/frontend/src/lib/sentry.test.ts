import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const initMock = vi.fn<(...args: unknown[]) => unknown>()
const captureExceptionMock = vi.fn<(...args: unknown[]) => unknown>()
const captureMessageMock = vi.fn<(...args: unknown[]) => unknown>()
const reactRouterV7IntegrationMock = vi.fn((..._args: unknown[]) => ({
    name: 'react-router-v7',
}))
const replayIntegrationMock = vi.fn((..._args: unknown[]) => ({
    name: 'replay',
}))

vi.mock('@sentry/react', () => ({
    init: (...args: unknown[]) => initMock(...args),
    captureException: (...args: unknown[]) => captureExceptionMock(...args),
    captureMessage: (...args: unknown[]) => captureMessageMock(...args),
    reactRouterV7BrowserTracingIntegration: (...args: unknown[]) =>
        reactRouterV7IntegrationMock(...args),
    // Kept mocked (but never wired by sentry.ts) so a regression that
    // re-adds replayIntegration to the integrations array is caught by
    // "does not configure Session Replay" below instead of silently passing.
    replayIntegration: (...args: unknown[]) => replayIntegrationMock(...args),
}))

import { captureFrontendException, initSentry, shouldDropEvent } from './sentry'
import { STALE_CHUNK_RELOAD_KEY } from './staleChunkReload'

const ORIGINAL_ENV = { ...import.meta.env }

function setEnv(values: Record<string, string | undefined>) {
    for (const [k, v] of Object.entries(values)) {
        if (v === undefined) {
            delete (import.meta.env as Record<string, unknown>)[k]
        } else {
            ;(import.meta.env as Record<string, unknown>)[k] = v
        }
    }
}

describe('initSentry', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    afterEach(() => {
        for (const key of [
            'VITE_SENTRY_DSN',
            'VITE_SENTRY_ENVIRONMENT',
            'VITE_SENTRY_RELEASE',
            'VITE_SENTRY_TRACES_SAMPLE_RATE',
        ]) {
            const original = (ORIGINAL_ENV as Record<string, unknown>)[key]
            if (original === undefined) {
                delete (import.meta.env as Record<string, unknown>)[key]
            } else {
                ;(import.meta.env as Record<string, unknown>)[key] = original
            }
        }
    })

    test('no-ops when DSN is missing', () => {
        setEnv({ VITE_SENTRY_DSN: undefined })
        initSentry()
        expect(initMock).not.toHaveBeenCalled()
    })

    test('calls Sentry.init with the configured DSN and env', () => {
        setEnv({
            VITE_SENTRY_DSN: 'https://abc@sentry.io/123',
            VITE_SENTRY_ENVIRONMENT: 'staging',
            VITE_SENTRY_RELEASE: 'lucky@2.12.0',
        })
        initSentry()
        expect(initMock).toHaveBeenCalledTimes(1)
        const config = initMock.mock.calls[0][0] as Record<string, unknown>
        expect(config.dsn).toBe('https://abc@sentry.io/123')
        expect(config.environment).toBe('staging')
        expect(config.release).toBe('lucky@2.12.0')
    })

    test('wires only the React Router v7 tracing integration', () => {
        setEnv({ VITE_SENTRY_DSN: 'https://abc@sentry.io/123' })
        initSentry()
        expect(reactRouterV7IntegrationMock).toHaveBeenCalledTimes(1)
        const config = initMock.mock.calls[0][0] as {
            integrations: Array<{ name: string }>
        }
        expect(config.integrations.map((i) => i.name)).toEqual([
            'react-router-v7',
        ])
    })

    test('does not configure Session Replay', () => {
        setEnv({ VITE_SENTRY_DSN: 'https://abc@sentry.io/123' })
        initSentry()
        expect(replayIntegrationMock).not.toHaveBeenCalled()
        const config = initMock.mock.calls[0][0] as Record<string, unknown>
        expect(config).not.toHaveProperty('replaysSessionSampleRate')
        expect(config).not.toHaveProperty('replaysOnErrorSampleRate')
    })

    test('respects custom tracing sample rate from env', () => {
        setEnv({
            VITE_SENTRY_DSN: 'https://abc@sentry.io/123',
            VITE_SENTRY_TRACES_SAMPLE_RATE: '0.25',
        })
        initSentry()
        const config = initMock.mock.calls[0][0] as Record<string, number>
        expect(config.tracesSampleRate).toBeCloseTo(0.25)
    })

    test('falls back to default tracing sample rate when env is missing', () => {
        setEnv({
            VITE_SENTRY_DSN: 'https://abc@sentry.io/123',
            VITE_SENTRY_TRACES_SAMPLE_RATE: undefined,
        })
        initSentry()
        const config = initMock.mock.calls[0][0] as Record<string, number>
        expect(config.tracesSampleRate).toBeCloseTo(0.1)
    })
})

describe('CSP violation reporting (#1283)', () => {
    function dispatchViolation(directive: string, blockedURI: string) {
        const event = new Event('securitypolicyviolation')
        Object.assign(event, {
            violatedDirective: directive,
            blockedURI,
            documentURI: 'http://localhost/',
            sourceFile: 'http://localhost/app.js',
            lineNumber: 1,
            disposition: 'report',
        })
        window.dispatchEvent(event)
    }

    beforeEach(() => {
        vi.clearAllMocks()
        setEnv({ VITE_SENTRY_DSN: 'https://abc@sentry.io/123' })
        initSentry()
    })

    test('forwards a CSP violation to Sentry as a warning', () => {
        dispatchViolation('img-src', 'https://blocked.example/a.png')

        expect(captureMessageMock).toHaveBeenCalledTimes(1)
        expect(captureMessageMock).toHaveBeenCalledWith(
            'CSP report: img-src blocked https://blocked.example/a.png',
            expect.objectContaining({
                level: 'warning',
                tags: { cspDirective: 'img-src' },
            }),
        )
    })

    test('dedupes repeated violations of the same directive+URI pair', () => {
        dispatchViolation('connect-src', 'https://blocked.example/api')
        dispatchViolation('connect-src', 'https://blocked.example/api')

        expect(captureMessageMock).toHaveBeenCalledTimes(1)
    })

    test('reports distinct directive+URI pairs separately', () => {
        dispatchViolation('style-src', 'https://blocked.example/a.css')
        dispatchViolation('style-src', 'https://blocked.example/b.css')

        expect(captureMessageMock).toHaveBeenCalledTimes(2)
    })
})

describe('captureFrontendException', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    test('forwards the error to Sentry without extra args by default', () => {
        const err = new Error('boom')
        captureFrontendException(err)
        expect(captureExceptionMock).toHaveBeenCalledWith(err, undefined)
    })

    test('forwards extra context when provided', () => {
        const err = new Error('boom')
        captureFrontendException(err, { guildId: '123' })
        expect(captureExceptionMock).toHaveBeenCalledWith(err, {
            extra: { guildId: '123' },
        })
    })
})

describe('shouldDropEvent', () => {
    const NOW = 1_000_000
    const chunkEvent = (value: string) => ({
        exception: { values: [{ type: 'TypeError', value }] },
    })
    const stamp = (at: number | string) => ({
        getItem: (k: string) =>
            k === STALE_CHUNK_RELOAD_KEY ? String(at) : null,
    })

    test.each([
        'Failed to fetch dynamically imported module: https://x/a.js',
        'Importing a module script failed.',
        'error loading dynamically imported module: https://x/a.js',
    ])('drops "%s" right after a stale chunk reload', (msg) => {
        expect(shouldDropEvent(chunkEvent(msg), stamp(NOW - 3_000), NOW)).toBe(
            true,
        )
    })

    test('keeps the chunk error once the reload stamp is older than 10 s', () => {
        const ev = chunkEvent('Failed to fetch dynamically imported module: x')
        expect(shouldDropEvent(ev, stamp(NOW - 11_000), NOW)).toBe(false)
    })

    test('keeps the chunk error when no reload was triggered', () => {
        const ev = chunkEvent('Failed to fetch dynamically imported module: x')
        expect(shouldDropEvent(ev, { getItem: () => null }, NOW)).toBe(false)
    })

    test('treats a throwing sessionStorage as no stamp', () => {
        const ev = chunkEvent('Failed to fetch dynamically imported module: x')
        const storage = {
            getItem: () => {
                throw new Error('blocked')
            },
        }
        expect(shouldDropEvent(ev, storage, NOW)).toBe(false)
    })

    test('drops the client network failure', () => {
        expect(
            shouldDropEvent(
                {
                    exception: {
                        values: [
                            {
                                type: 'ApiError',
                                value: 'Unable to connect to the server',
                            },
                        ],
                    },
                },
                { getItem: () => null },
                NOW,
            ),
        ).toBe(true)
    })

    test('passes every other event through', () => {
        expect(
            shouldDropEvent(
                chunkEvent(
                    "Cannot read properties of undefined (reading 'default')",
                ),
                stamp(NOW - 1_000),
                NOW,
            ),
        ).toBe(false)
        expect(shouldDropEvent({ message: 'hi' }, stamp(NOW), NOW)).toBe(false)
    })
})

describe('shouldDropEvent edge cases', () => {
    const NOW = 1_000_000
    const stamp = (at: number) => ({ getItem: () => String(at) })

    test('drops "Unable to preload CSS" right after a reload', () => {
        const ev = {
            exception: {
                values: [{ value: 'Unable to preload CSS for /assets/a.css' }],
            },
        }
        expect(shouldDropEvent(ev, stamp(NOW - 1_000), NOW)).toBe(true)
    })

    test('keeps the event when the stamp is in the future', () => {
        const ev = {
            exception: {
                values: [{ value: 'Importing a module script failed.' }],
            },
        }
        expect(shouldDropEvent(ev, stamp(NOW + 5_000), NOW)).toBe(false)
    })

    test('keeps an unrelated outer error whose cause is the network failure', () => {
        // Sentry linked errors prepend causes, so the outermost error is last.
        const ev = {
            exception: {
                values: [
                    { value: 'Unable to connect to the server' },
                    { value: 'Settings failed to load' },
                ],
            },
        }
        expect(shouldDropEvent(ev, { getItem: () => null }, NOW)).toBe(false)
    })
})

describe('initSentry beforeSend', () => {
    test('drops filtered events and returns others unchanged', () => {
        setEnv({ VITE_SENTRY_DSN: 'https://abc@sentry.io/123' })
        initSentry()
        const config = initMock.mock.calls.at(-1)?.[0] as {
            beforeSend: (e: unknown) => unknown
        }
        const keep = { exception: { values: [{ value: 'boom' }] } }
        expect(config.beforeSend(keep)).toBe(keep)
        expect(
            config.beforeSend({
                exception: {
                    values: [{ value: 'Unable to connect to the server' }],
                },
            }),
        ).toBeNull()
    })
})

describe('initSentry beforeSend with blocked storage', () => {
    test('keeps the event when reading window.sessionStorage throws', () => {
        setEnv({ VITE_SENTRY_DSN: 'https://abc@sentry.io/123' })
        initSentry()
        const config = initMock.mock.calls.at(-1)?.[0] as {
            beforeSend: (e: unknown) => unknown
        }
        const spy = vi
            .spyOn(window, 'sessionStorage', 'get')
            .mockImplementation(() => {
                throw new DOMException('denied', 'SecurityError')
            })
        try {
            const ev = { exception: { values: [{ value: 'boom' }] } }
            expect(config.beforeSend(ev)).toBe(ev)
        } finally {
            spy.mockRestore()
        }
    })
})
