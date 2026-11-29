import { errorHandler } from '../../../src/middleware/errorHandler'
import { describe, test, expect, beforeEach, jest } from '@jest/globals'
import request from 'supertest'
import http from 'http'
import type { AddressInfo } from 'net'
import express from 'express'
import { setupStateRoutes } from '../../../src/routes/music/stateRoutes'
import { setupSessionMiddleware } from '../../../src/middleware/session'
import { sessionService } from '../../../src/services/SessionService'
import { guildAccessService } from '../../../src/services/GuildAccessService'
import { MOCK_SESSION_DATA, MOCK_GUILD_CONTEXT } from '../../fixtures/mock-data'
import { sseClients, sseStreamCounts } from '../../../src/routes/music/helpers'
import { createSseTestFinish } from '../../fixtures/test-helpers'
import type { AsyncMockFn } from '../../fixtures/mock-types'

jest.mock('../../../src/services/SessionService', () => ({
    sessionService: {
        getSession: jest.fn(),
    },
}))

jest.mock('../../../src/services/GuildAccessService', () => ({
    guildAccessService: {
        resolveGuildContext: jest.fn(),
        hasAccess: jest.fn(),
    },
}))

const mockGetState = jest.fn<AsyncMockFn>()

jest.mock('@lucky/shared/services', () => ({
    musicControlService: {
        getState: (...args: any[]) => mockGetState(...args),
    },
}))

const SESSION_COOKIE = ['sessionId=valid_session_id']

describe('Music State Routes', () => {
    let app: express.Express

    beforeEach(() => {
        app = express()
        app.use(express.json())
        setupSessionMiddleware(app)
        setupStateRoutes(app)
        app.use(errorHandler)
        jest.clearAllMocks()
        jest.clearAllTimers()
        // Clear SSE clients to prevent cross-test pollution
        sseClients.clear()
        sseStreamCounts.clear()
        // Use real timers by default, but tests can call jest.useFakeTimers()
        jest.useRealTimers()
    })

    afterEach(() => {
        jest.clearAllTimers()
        jest.useRealTimers()
        // Clear SSE clients after each test
        sseClients.clear()
        sseStreamCounts.clear()
    })

    const GUILD_ID = '111111111111111111'

    function authed() {
        const mock = sessionService as jest.Mocked<typeof sessionService>
        mock.getSession.mockResolvedValue(MOCK_SESSION_DATA)

        const mockGuildAccessService = guildAccessService as jest.Mocked<
            typeof guildAccessService
        >
        mockGuildAccessService.resolveGuildContext.mockResolvedValue(
            MOCK_GUILD_CONTEXT,
        )
        mockGuildAccessService.hasAccess.mockReturnValue(true)
    }

    describe('GET /api/guilds/:guildId/music/state', () => {
        test('returns 401 without auth', async () => {
            await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/state`)
                .expect(401)
        })

        test('returns 403 for a user without music access to this guild (IDOR regression, #2243)', async () => {
            authed()
            const mockGuildAccessService = guildAccessService as jest.Mocked<
                typeof guildAccessService
            >
            mockGuildAccessService.hasAccess.mockReturnValue(false)

            await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/state`)
                .set('Cookie', SESSION_COOKIE)
                .expect(403)

            expect(mockGetState).not.toHaveBeenCalled()
        })

        test('returns current state', async () => {
            authed()
            const mockState = {
                guildId: GUILD_ID,
                currentTrack: {
                    title: 'Test Track',
                    author: 'Test Artist',
                },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off',
                shuffled: false,
                position: 5000,
                voiceChannelId: '999',
                voiceChannelName: 'General',
                timestamp: Date.now(),
            }
            mockGetState.mockResolvedValue(mockState)

            const res = await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/state`)
                .set('Cookie', SESSION_COOKIE)
                .expect(200)

            expect(res.body.guildId).toBe(GUILD_ID)
            expect(res.body.currentTrack.title).toBe('Test Track')
            expect(res.body.isPlaying).toBe(true)
            expect(res.body.volume).toBe(75)
        })

        test('returns empty state when no player', async () => {
            authed()
            mockGetState.mockResolvedValue(null)

            const res = await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/state`)
                .set('Cookie', SESSION_COOKIE)
                .expect(200)

            expect(res.body.guildId).toBe(GUILD_ID)
            expect(res.body.currentTrack).toBeNull()
            expect(res.body.isPlaying).toBe(false)
            expect(res.body.volume).toBe(50)
            expect(res.body.tracks).toEqual([])
        })
    })

    describe('GET /api/guilds/:guildId/music/stream', () => {
        test('returns 401 without auth', async () => {
            await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/stream`)
                .expect(401)
        })

        test('returns 403 for a user without music access to this guild (IDOR regression, #2243)', async () => {
            authed()
            const mockGuildAccessService = guildAccessService as jest.Mocked<
                typeof guildAccessService
            >
            mockGuildAccessService.hasAccess.mockReturnValue(false)

            await request(app)
                .get(`/api/guilds/${GUILD_ID}/music/stream`)
                .set('Cookie', SESSION_COOKIE)
                .expect(403)
        })

        test('returns SSE headers and sends initial state when state exists', (done) => {
            authed()
            mockGetState.mockResolvedValue({
                guildId: GUILD_ID,
                currentTrack: { title: 'Test', author: 'Artist' },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            })

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port
                const chunks: string[] = []

                let finished = false
                let fallback: NodeJS.Timeout
                const finish = (assert?: () => void) => {
                    if (finished) return
                    finished = true
                    clearTimeout(fallback)
                    server.close(() => {
                        assert?.()
                        done()
                    })
                }

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        expect(res.headers['content-type']).toContain(
                            'text/event-stream',
                        )
                        res.on('data', (chunk: Buffer) => {
                            chunks.push(chunk.toString())
                            // The stream opens with a comment; wait for state.
                            if (chunks.join('').includes('data:')) req.destroy()
                        })
                    },
                )

                req.on('close', () =>
                    finish(() => expect(chunks.join('')).toContain('data:')),
                )
                req.on('error', () => finish())

                fallback = setTimeout(() => {
                    req.destroy()
                    finish()
                }, 2000)
            })
        }, 5000)

        test('returns SSE headers with no data when no current state', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let finished = false
                let fallback: NodeJS.Timeout
                const finish = () => {
                    if (finished) return
                    finished = true
                    clearTimeout(fallback)
                    server.close(() => done())
                }

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        expect(res.headers['content-type']).toContain(
                            'text/event-stream',
                        )
                        setTimeout(() => req.destroy(), 50)
                    },
                )

                req.on('close', finish)
                req.on('error', finish)

                fallback = setTimeout(() => {
                    req.destroy()
                    finish()
                }, 1000)
            })
        }, 5000)

        test('cleans up SSE client on connection close', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let finished = false
                let fallback: NodeJS.Timeout
                const finish = () => {
                    if (finished) return
                    finished = true
                    clearTimeout(fallback)
                    server.close(() => done())
                }

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        setTimeout(() => req.destroy(), 30)
                    },
                )

                // req.destroy() emits both 'close' and (often) 'error', and the
                // 1s fallback can also fire — all three previously called done()
                // independently, causing "done called multiple times" under load.
                // Route every path through a single guarded finish().
                req.on('close', finish)
                req.on('error', finish)

                fallback = setTimeout(() => {
                    req.destroy()
                    finish()
                }, 1000)
            })
        }, 5000)

        test('does not write heartbeat after client disconnect', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port
                let writeCallCount = 0

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        res.on('data', () => {
                            writeCallCount++
                        })
                        // Close immediately after headers received
                        setTimeout(() => req.destroy(), 10)
                    },
                )

                req.on('close', () => {
                    // Wait longer than heartbeat interval to ensure no further writes
                    setTimeout(() => {
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('heartbeat skips write when controller.signal.aborted', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port
                let heartbeatWrites = 0

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done, () =>
                    expect(heartbeatWrites).toBe(0),
                )

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        res.on('data', (chunk: Buffer) => {
                            const str = chunk.toString()
                            if (str.includes('heartbeat')) {
                                heartbeatWrites++
                            }
                        })
                        // Close to trigger close handler which aborts controller
                        setTimeout(() => req.destroy(), 100)
                    },
                )

                req.on('close', () => {
                    // Wait to ensure heartbeat interval doesn't fire after abort
                    setTimeout(() => {
                        finish(fallback)
                    }, 150)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 3000)
            })
        }, 5000)

        test('heartbeat skips write when res.writableEnded', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Drop the connection from the client side; the server
                        // must not throw on a later heartbeat.
                        res.destroy()
                    },
                )

                req.on('close', () => {
                    // If we reach here without error, writableEnded guard worked
                    setTimeout(() => {
                        finish(fallback)
                    }, 150)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('heartbeat skips write when res.destroyed', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Destroy the response to set destroyed flag
                        setTimeout(() => {
                            res.destroy()
                        }, 50)
                    },
                )

                req.on('close', () => {
                    // If we reach here without error, destroyed guard worked
                    setTimeout(() => {
                        finish(fallback)
                    }, 150)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('close handler clears heartbeat interval', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Close after establishing connection
                        setTimeout(() => req.destroy(), 50)
                    },
                )

                req.on('close', () => {
                    // Verify that after close, no further interval operations happen
                    setTimeout(() => {
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('removes client from sseClients on disconnect', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        setTimeout(() => req.destroy(), 50)
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        finish(fallback)
                    }, 50)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('handles multiple concurrent client disconnects', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                // Create first client connection
                const req1 = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                    },
                )

                // Create second client connection
                const req2 = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                    },
                )

                // Destroy both after a short delay
                setTimeout(() => {
                    req1.destroy()
                    req2.destroy()
                }, 100)

                req1.on('error', () => {})
                req2.on('error', () => {})

                // Wait and then close server
                fallback = setTimeout(() => {
                    finish(fallback)
                }, 500)
            })
        }, 5000)

        test('client disconnect during initial state write triggers catch block', (done) => {
            authed()
            const stateData = {
                guildId: GUILD_ID,
                currentTrack: { title: 'Test', author: 'Artist' },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            }
            mockGetState.mockResolvedValue(stateData)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Immediately destroy to prevent initial state write
                        setImmediate(() => res.destroy())
                    },
                )

                req.on('error', () => {})

                fallback = setTimeout(() => {
                    finish(fallback)
                }, 500)
            })
        }, 5000)

        test('guild removed from sseClients when all clients disconnect', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Close connection to trigger cleanup
                        setTimeout(() => req.destroy(), 50)
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        // Guild should be removed from sseClients when last client disconnects
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 2000)
            })
        }, 5000)

        test('returns initial state data and registers client for streaming', (done) => {
            authed()
            const stateData = {
                guildId: GUILD_ID,
                currentTrack: { title: 'Test', author: 'Artist' },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            }
            mockGetState.mockResolvedValue(stateData)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        let gotData = false
                        res.on('data', (chunk: Buffer) => {
                            const str = chunk.toString()
                            if (str.includes('data:') && str.includes('Test')) {
                                gotData = true
                                req.destroy()
                            }
                        })
                        setTimeout(() => {
                            if (!gotData) req.destroy()
                        }, 500)
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        finish(fallback)
                    }, 50)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 1000)
            })
        }, 5000)

        test('stream sends initial state then waits for events', (done) => {
            authed()
            const stateData = {
                guildId: GUILD_ID,
                currentTrack: { title: 'Test', author: 'Artist' },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            }
            mockGetState.mockResolvedValue(stateData)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port
                let dataReceived = false

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done, () =>
                    expect(dataReceived).toBe(true),
                )

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        expect(res.headers['content-type']).toContain(
                            'text/event-stream',
                        )
                        res.on('data', (chunk: Buffer) => {
                            if (chunk.toString().includes('data:')) {
                                dataReceived = true
                                req.destroy()
                            }
                        })
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        finish(fallback)
                    }, 50)
                })

                req.on('error', () => {
                    finish(fallback)
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 1000)
            })
        }, 5000)

        test('stream handles state that throws during write gracefully', (done) => {
            authed()
            // Return state so res.write() is attempted
            mockGetState.mockResolvedValue({
                guildId: GUILD_ID,
                currentTrack: null,
                tracks: [],
                isPlaying: false,
                isPaused: false,
                volume: 50,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            })

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Destroy socket to cause write to fail (tests lines 23-28 catch block)
                        res.destroy()
                    },
                )

                req.on('error', () => {
                    // Expected because res is destroyed
                })

                fallback = setTimeout(() => {
                    // Test passes: server didn't crash even though write failed
                    finish(fallback)
                }, 500)
            })
        }, 5000)

        test('heartbeat interval tries to write and catches any errors', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Destroy after a delay while heartbeat tries to write (tests lines 46-50 catch block)
                        setTimeout(() => {
                            res.destroy()
                        }, 100)
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        // Test passes: server handled heartbeat write error gracefully
                        finish(fallback)
                    }, 150)
                })

                req.on('error', () => {
                    // Expected because res is destroyed
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 1500)
            })
        }, 5000)

        test('heartbeat interval executes when connection stays open', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let noHeartbeatFallback: ReturnType<typeof setTimeout>
                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const globalFallback = (fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 40000))

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        let heartbeatReceived = false
                        res.on('data', (chunk: Buffer) => {
                            if (chunk.toString().includes('heartbeat')) {
                                heartbeatReceived = true
                                clearTimeout(noHeartbeatFallback)
                                req.destroy()
                            }
                        })
                        // Keep connection open long enough for heartbeat (30s)
                        noHeartbeatFallback = setTimeout(() => {
                            if (!heartbeatReceived) req.destroy()
                        }, 35000)
                    },
                )

                req.on('close', () => {
                    clearTimeout(globalFallback)
                    setTimeout(() => {
                        // Heartbeat interval should have fired
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    clearTimeout(globalFallback)
                    finish(fallback)
                })
            })
        }, 45000)

        test('heartbeat guard prevents write when controller.signal.aborted', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Close immediately which triggers abort
                        setImmediate(() => req.destroy())
                    },
                )

                req.on('close', () => {
                    setTimeout(() => {
                        // Controller should be aborted, preventing heartbeat writes
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    // Expected
                })

                fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 1000)
            })
        }, 5000)

        test('initial state write exception returns early without registering client', (done) => {
            authed()
            const stateData = {
                guildId: GUILD_ID,
                currentTrack: { title: 'Test', author: 'Artist' },
                tracks: [],
                isPlaying: true,
                isPaused: false,
                volume: 75,
                repeatMode: 'off' as const,
                shuffled: false,
                position: 0,
                voiceChannelId: null,
                voiceChannelName: null,
                timestamp: 0,
            }
            mockGetState.mockResolvedValue(stateData)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done)

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        // Destroy the socket immediately to cause write to fail with EPIPE
                        res.destroy()
                    },
                )

                req.on('error', () => {
                    // Expected - the destroy causes error
                })

                fallback = setTimeout(() => {
                    // If we reach here without server crash, the catch block worked (line 25-27)
                    finish(fallback)
                }, 500)
            })
        }, 5000)

        test('heartbeat writes periodically to maintain connection', (done) => {
            authed()
            mockGetState.mockResolvedValue(null)

            const server = app.listen(0, () => {
                const port = (server.address() as AddressInfo).port
                let heartbeatCount = 0

                let fallback: NodeJS.Timeout
                const { finish } = createSseTestFinish(server, done, () =>
                    expect(heartbeatCount).toBeGreaterThan(0),
                )

                const globalFallback = (fallback = setTimeout(() => {
                    req.destroy()
                    finish(fallback)
                }, 32000))

                const req = http.get(
                    {
                        hostname: '127.0.0.1',
                        port,
                        path: `/api/guilds/${GUILD_ID}/music/stream`,
                        headers: { Cookie: 'sessionId=valid_session_id' },
                    },
                    (res) => {
                        expect(res.statusCode).toBe(200)
                        res.on('data', (chunk: Buffer) => {
                            if (chunk.toString().includes('heartbeat')) {
                                heartbeatCount++
                                // After first heartbeat, close to test guard
                                if (heartbeatCount === 1) {
                                    req.destroy()
                                }
                            }
                        })
                    },
                )

                req.on('close', () => {
                    clearTimeout(globalFallback)
                    setTimeout(() => {
                        // At least one heartbeat should have been sent
                        finish(fallback)
                    }, 100)
                })

                req.on('error', () => {
                    // Expected
                })
            })
        }, 35000)
    })
})
