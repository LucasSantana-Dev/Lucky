import { readFile } from 'node:fs/promises'
import {
    bindSourceAudioQuality,
    takeSourceAudioQuality,
} from './sourceAudioQuality'
jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }))
import { EventEmitter } from 'events'
import { PassThrough, Writable } from 'stream'

// --- mocks (declared before imports) ---
const mockSpawn = jest.fn()
const mockInfoLog = jest.fn()
const mockWarnLog = jest.fn()

jest.mock('node:child_process', () => ({
    spawn: (...args: unknown[]) => mockSpawn(...args),
}))
const mockStatSync = jest.fn()
const mockAccessSync = jest.fn()
const mockMkdtempSync = jest.fn((prefix: string) => `${prefix}XXXXXX`)
const mockRmSync = jest.fn()
const mockCopyFileSync = jest.fn()
jest.mock('node:fs', () => ({
    copyFileSync: (...args: unknown[]) => mockCopyFileSync(...args),
    statSync: (...args: unknown[]) => mockStatSync(...args),
    accessSync: (...args: unknown[]) => mockAccessSync(...args),
    mkdtempSync: (prefix: string) => mockMkdtempSync(prefix),
    rmSync: (...args: unknown[]) => mockRmSync(...args),
    constants: { R_OK: 4 },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: (...args: unknown[]) => mockInfoLog(...args),
    warnLog: (...args: unknown[]) => mockWarnLog(...args),
}))

import {
    searchYtDlpCandidates,
    streamViaYtDlp,
    streamViaYtDlpSearch,
    PLAIN_BOTCHECK_SKIP_MAX_MS,
    PLAIN_BOTCHECK_SKIP_WINDOW_MS,
    YTDLP_COOKIES_STREAM_START_TIMEOUT_MS,
    YTDLP_KILL_ESCALATION_MS,
    YTDLP_UNREAD_STREAM_GRACE_MS,
    YTDLP_PAUSED_STREAM_BUFFER_BYTES,
    YTDLP_PAUSED_STREAM_BUFFER_MS,
    YTDLP_STALLED_STREAM_KILL_MS,
    YTDLP_SEARCH_RESOLVE_TIMEOUT_MS,
    YTDLP_STREAM_START_TIMEOUT_MS,
    __resetPlainBotCheckStateForTests,
    __resetYtdlpCookiesLogStateForTests,
    __resetYtdlpPotLogStateForTests,
} from './ytdlpProcess'
import {
    isYtDlpBlocked,
    recordYtDlpFailure,
    recordYtDlpSuccess,
} from './ytdlpBlockBreaker'
import {
    extractionFailuresTotal,
    ytdlpLiveProcesses,
} from '../../utils/monitoring/prometheus'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type FakeProc = EventEmitter & {
    stdout: PassThrough
    stderr: PassThrough
    kill: jest.Mock
}

// Every fake child ends its lifecycle after the test, so the shared
// live-process gauge and the kill timers do not carry over to the next one.
const fakeProcs: FakeProc[] = []
afterEach(() => {
    for (const proc of fakeProcs.splice(0)) proc.emit('exit', null, null)
})

function makeFakeProc(): FakeProc {
    const proc = new EventEmitter() as FakeProc
    fakeProcs.push(proc)
    proc.stdout = new PassThrough()
    proc.stderr = new PassThrough()
    proc.kill = jest.fn()
    return proc
}

// ---------------------------------------------------------------------------
// streamViaYtDlp — URL validation
// ---------------------------------------------------------------------------

describe('streamViaYtDlp – URL validation', () => {
    it('keeps the selected audio format off stdout', async () => {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => proc.stdout.emit('data', Buffer.from('bytes')))
        jest.mocked(readFile).mockResolvedValueOnce('mp4a.40.2|NA|44100')
        const stream = await streamViaYtDlp('https://youtu.be/x')
        const track = {}
        bindSourceAudioQuality(track, stream)
        expect(takeSourceAudioQuality(track)).toEqual({
            sourceCodec: 'mp4a.40.2',
            sourceBitrateKbps: null,
            sourceSampleRateHz: 44100,
        })
        expect(mockSpawn).toHaveBeenCalledWith(
            expect.any(String),
            expect.arrayContaining([
                '--print-to-file',
                'before_dl:%(acodec).32s|%(abr).16s|%(asr).16s|%(duration).16s',
                'source-audio.txt',
            ]),
            expect.any(Object),
        )
    })
    it.each([
        ['not-a-url', 'yt-dlp: invalid URL'],
        [
            'http://www.youtube.com/watch?v=abc',
            'yt-dlp: only https URLs are allowed',
        ],
        ['https://evil.example.com/video', 'yt-dlp: domain not in allowlist'],
    ])('rejects on validation error: %s', async (url, expectedError) => {
        await expect(streamViaYtDlp(url)).rejects.toThrow(expectedError)
    })

    it.each([
        'https://www.youtube.com/watch?v=x',
        'https://youtu.be/x',
        'https://soundcloud.com/artist/track',
    ])('accepts allowed domain: %s', async (url) => {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => proc.stdout.emit('data', Buffer.from('bytes')))
        await expect(streamViaYtDlp(url)).resolves.toBeDefined()
    })
})

// ---------------------------------------------------------------------------
// streamViaYtDlp — cookies (#2034 / ADR 2026-06-18)
// ---------------------------------------------------------------------------

describe('streamViaYtDlp – cookies only on a sign-in challenge (#2653)', () => {
    const validUrl = 'https://www.youtube.com/watch?v=abc123'
    const cookiesPath = '/app/secrets/youtube-cookies.txt'
    const originalEnv = process.env.YTDLP_COOKIES_FILE
    const SIGN_IN =
        "ERROR: [youtube] abc123: Sign in to confirm you're not a bot\n"
    const AGE_GATE =
        'ERROR: [youtube] abc123: Sign in to confirm your age. This video may be inappropriate for some users.\n'
    const FORBIDDEN =
        'ERROR: unable to download video data: HTTP Error 403: Forbidden\n'

    // Each spawn returns a process that either streams or fails with the
    // given stderr line, so a test can script the first and the retry.
    function procThat(outcome: 'ok' | string) {
        const proc = makeFakeProc()
        setImmediate(() => {
            if (outcome === 'ok') {
                proc.stdout.emit('data', Buffer.from('bytes'))
                return
            }
            proc.stderr.emit('data', Buffer.from(outcome))
            proc.emit('close', 1)
        })
        return proc
    }

    function script(...outcomes: Array<'ok' | string>) {
        for (const outcome of outcomes) {
            mockSpawn.mockImplementationOnce(() => procThat(outcome))
        }
    }

    const spawnArgs = (call: number) =>
        mockSpawn.mock.calls[call]?.[1] as string[]

    // Two plain bot-checks within the window arm the shortcut (#3333):
    // plain → bot-check → cookies → ok, twice. Spawns 4 processes.
    async function armFastPath() {
        script(SIGN_IN, 'ok', SIGN_IN, 'ok')
        await streamViaYtDlp(validUrl)
        await streamViaYtDlp(validUrl)
    }

    function readableCookies() {
        process.env.YTDLP_COOKIES_FILE = cookiesPath
        mockStatSync.mockReturnValue({ isFile: () => true })
        mockAccessSync.mockReturnValue(undefined)
    }

    beforeEach(() => {
        __resetYtdlpCookiesLogStateForTests()
        __resetPlainBotCheckStateForTests()
        mockSpawn.mockReset()
        mockStatSync.mockReset()
        mockMkdtempSync.mockClear()
        mockRmSync.mockClear()
        mockCopyFileSync.mockReset()
        mockAccessSync.mockReset()
        mockInfoLog.mockReset()
        mockWarnLog.mockReset()
    })

    afterEach(() => {
        if (originalEnv === undefined) delete process.env.YTDLP_COOKIES_FILE
        else process.env.YTDLP_COOKIES_FILE = originalEnv
    })

    it('never passes --cookies on the first attempt, even when configured', async () => {
        readableCookies()
        script('ok')

        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(1)
        expect(spawnArgs(0)).not.toContain('--cookies')
    })

    it('runs each yt-dlp in its own temp dir and removes it on close', async () => {
        script(FORBIDDEN, 'ok')

        await streamViaYtDlp(validUrl)

        const cwdOf = (call: number) =>
            (mockSpawn.mock.calls[call]?.[2] as { cwd?: string }).cwd
        expect(mockMkdtempSync).toHaveBeenCalledTimes(2)
        expect(cwdOf(0)).toBe(mockMkdtempSync.mock.results[0]?.value)
        expect(cwdOf(1)).toBe(mockMkdtempSync.mock.results[1]?.value)
        // The first run failed and closed; the second is still streaming.
        expect(mockRmSync).toHaveBeenCalledTimes(1)
        expect(mockRmSync).toHaveBeenCalledWith(cwdOf(0), {
            recursive: true,
            force: true,
        })
    })

    // Both sign-in challenges retry with cookies on purpose: a logged-in
    // session is what an age-gated video needs. The block breaker matches
    // only the bot-check (#2779), so the two must not be narrowed together.
    it.each([
        ['the bot-check', SIGN_IN],
        ['the age gate', AGE_GATE],
    ])(
        'retries once with --cookies <file> on %s',
        async (_label, challenge) => {
            readableCookies()
            script(challenge, 'ok')

            await streamViaYtDlp(validUrl)

            expect(mockSpawn).toHaveBeenCalledTimes(2)
            const args = spawnArgs(1)
            // yt-dlp gets a private copy in its work dir, never the file.
            const workDir = mockSpawn.mock.calls[1]?.[2]?.cwd as string
            expect(args[args.indexOf('--cookies') + 1]).toBe(
                `${workDir}/cookies.txt`,
            )
            expect(mockCopyFileSync).toHaveBeenCalledWith(
                cookiesPath,
                `${workDir}/cookies.txt`,
            )
        },
    )

    it('falls back to the configured file when the private copy fails', async () => {
        readableCookies()
        mockCopyFileSync.mockImplementationOnce(() => {
            throw new Error('ENOSPC')
        })
        script(SIGN_IN, 'ok')

        await streamViaYtDlp(validUrl)

        const args = spawnArgs(1)
        expect(args[args.indexOf('--cookies') + 1]).toBe(cookiesPath)
    })

    it('does not retry with an empty cookies file', async () => {
        process.env.YTDLP_COOKIES_FILE = cookiesPath
        mockStatSync.mockReturnValue({ isFile: () => true, size: 0 })
        mockAccessSync.mockReturnValue(undefined)
        script(SIGN_IN)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            /Sign in to confirm/,
        )

        expect(mockSpawn).toHaveBeenCalledTimes(1)
    })

    it('retries a 403 once without cookies, even when cookies are configured', async () => {
        readableCookies()
        script(FORBIDDEN, 'ok')

        await expect(streamViaYtDlp(validUrl)).resolves.toBeDefined()
        expect(mockSpawn).toHaveBeenCalledTimes(2)
        expect(spawnArgs(1)).not.toContain('--cookies')
    })

    it('counts a recovered bot-check once as botcheck (#2864)', async () => {
        readableCookies()
        script(SIGN_IN, 'ok')
        const incSpy = jest.spyOn(extractionFailuresTotal, 'inc')

        await streamViaYtDlp(validUrl)

        expect(incSpy).toHaveBeenCalledTimes(1)
        expect(incSpy).toHaveBeenCalledWith({ type: 'botcheck' })
        incSpy.mockRestore()
    })

    it('does not count a SoundCloud 403 as a YouTube failure (#2864)', async () => {
        script(FORBIDDEN, 'ok')
        const incSpy = jest.spyOn(extractionFailuresTotal, 'inc')

        await streamViaYtDlp('https://soundcloud.com/artist/track')

        expect(mockSpawn).toHaveBeenCalledTimes(2)
        expect(incSpy).not.toHaveBeenCalled()
        incSpy.mockRestore()
    })

    it('gives up after a second 403 (one retry, no loop)', async () => {
        readableCookies()
        script(FORBIDDEN, FORBIDDEN, 'ok')

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')
        expect(mockSpawn).toHaveBeenCalledTimes(2)
    })

    it('does not retry a 403 on the cookies attempt (no chained retries)', async () => {
        readableCookies()
        script(SIGN_IN, FORBIDDEN, 'ok')

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')
        expect(mockSpawn).toHaveBeenCalledTimes(2)
    })

    const cookiesRejectedWarns = () =>
        mockWarnLog.mock.calls.filter((call) =>
            String(
                (call[0] as { message?: string } | undefined)?.message,
            ).includes('still got the sign-in check with cookies'),
        )

    it('warns once that the cookies are rejected when the cookies retry hits the sign-in check again', async () => {
        readableCookies()
        // Play 1: plain → sign-in → cookies → sign-in (warns, records bot-check).
        // Play 2: plain → sign-in → cookies → sign-in (cooldown suppresses warn).
        script(SIGN_IN, SIGN_IN, SIGN_IN, SIGN_IN)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            'Sign in to confirm',
        )
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            'Sign in to confirm',
        )

        expect(mockSpawn).toHaveBeenCalledTimes(4)
        expect(cookiesRejectedWarns()).toHaveLength(1)
        expect(cookiesRejectedWarns()[0]?.[0]).toMatchObject({
            data: { cookiesFile: cookiesPath },
        })
    })

    it('warns once that yt-dlp cannot parse the cookies file', async () => {
        readableCookies()
        const UNPARSEABLE = `ERROR: '${cookiesPath}' does not look like a Netscape format cookies file\n`
        script(SIGN_IN, UNPARSEABLE, SIGN_IN, UNPARSEABLE)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            'does not look like a Netscape format',
        )
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            'does not look like a Netscape format',
        )

        const unparseableWarns = mockWarnLog.mock.calls.filter((call) =>
            String(
                (call[0] as { message?: string } | undefined)?.message,
            ).includes('cannot parse the cookies file'),
        )
        expect(unparseableWarns).toHaveLength(1)
        expect(unparseableWarns[0]?.[0]).toMatchObject({
            data: { cookiesFile: cookiesPath },
        })
        expect(cookiesRejectedWarns()).toHaveLength(0)
    })

    it('does not blame the cookies when the fast-path cookies attempt fails with 403', async () => {
        readableCookies()
        // Plays 1-2 arm the shortcut; play 3 uses fast-path → 403 (not a sign-in, no warn).
        await armFastPath()
        script(FORBIDDEN)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')

        expect(cookiesRejectedWarns()).toHaveLength(0)
    })

    it.each([
        ['an unavailable video', 'ERROR: Video unavailable\n'],
        ['an empty download', ''],
        ['an HTTP 429', 'ERROR: HTTP Error 429: Too Many Requests\n'],
    ])('does not retry %s', async (_label, outcome) => {
        readableCookies()
        script(outcome, 'ok')

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            /^yt-dlp exited with code 1/,
        )
        expect(mockSpawn).toHaveBeenCalledTimes(1)
    })

    describe('with the real block breaker', () => {
        beforeEach(() => recordYtDlpSuccess())
        afterEach(() => recordYtDlpSuccess())

        // Mirrors resilientStreamBridge: success -> recordYtDlpSuccess,
        // rejection -> recordYtDlpFailure.
        async function playLikeBridge(): Promise<void> {
            try {
                await streamViaYtDlp(validUrl)
                recordYtDlpSuccess()
            } catch (error) {
                recordYtDlpFailure(error)
            }
        }

        it('a recovered 403 never reaches the breaker', async () => {
            const incSpy = jest.spyOn(extractionFailuresTotal, 'inc')
            for (let i = 0; i < 3; i++) {
                script(FORBIDDEN, 'ok')
                await playLikeBridge()
            }
            expect(isYtDlpBlocked()).toBe(false)
            // recordYtDlpSuccess clears the streak, so also prove the failure
            // recorder was never reached: each first 403 is counted once by
            // countYtDlpFailure (#2864); recordYtDlpFailure would add a second.
            expect(incSpy).toHaveBeenCalledTimes(3)
            for (const call of incSpy.mock.calls) {
                expect(call[0]).toEqual({ type: 'forbidden' })
            }
            incSpy.mockRestore()
        })

        it('403 on both attempts counts once, and two such plays open it', async () => {
            script(FORBIDDEN, FORBIDDEN)
            await playLikeBridge()
            expect(isYtDlpBlocked()).toBe(false)

            script(FORBIDDEN, FORBIDDEN)
            await playLikeBridge()
            expect(isYtDlpBlocked()).toBe(true)
        })
    })

    it.each([
        ['unset', () => delete process.env.YTDLP_COOKIES_FILE],
        [
            'missing',
            () => {
                process.env.YTDLP_COOKIES_FILE = cookiesPath
                mockStatSync.mockImplementation(() => {
                    throw new Error('ENOENT')
                })
            },
        ],
        [
            'a directory',
            () => {
                process.env.YTDLP_COOKIES_FILE = cookiesPath
                mockStatSync.mockReturnValue({ isFile: () => false })
            },
        ],
        [
            'unreadable',
            () => {
                process.env.YTDLP_COOKIES_FILE = cookiesPath
                mockStatSync.mockReturnValue({ isFile: () => true })
                mockAccessSync.mockImplementation(() => {
                    throw new Error('EACCES: permission denied')
                })
            },
        ],
    ])('does not retry when the cookies file is %s', async (_label, setup) => {
        setup()
        script(SIGN_IN)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('Sign in')
        expect(mockSpawn).toHaveBeenCalledTimes(1)
    })

    it('logs the missing/applied transition once each, not per retry', async () => {
        process.env.YTDLP_COOKIES_FILE = cookiesPath
        mockStatSync.mockImplementation(() => {
            throw new Error('ENOENT')
        })
        script(SIGN_IN, SIGN_IN)
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            "Sign in to confirm you're not a bot",
        )
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            "Sign in to confirm you're not a bot",
        )
        expect(mockWarnLog).toHaveBeenCalledTimes(1)
        expect(mockWarnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: expect.stringContaining('not a readable file'),
            }),
        )

        readableCookies()
        // Both plays take the cookies retry after a plain bot-check.
        script(SIGN_IN, 'ok', SIGN_IN, 'ok')
        await streamViaYtDlp(validUrl)
        await streamViaYtDlp(validUrl)
        const applied = mockInfoLog.mock.calls.filter(
            (call) =>
                (call[0] as { message?: string }).message ===
                'Bridge: yt-dlp cookies file applied',
        )
        expect(applied).toHaveLength(1)
    })

    const attemptLogs = () =>
        mockInfoLog.mock.calls
            .map((call) => call[0] as { message?: string; data?: unknown })
            .filter((entry) => entry.message === 'Bridge: yt-dlp attempt')
            .map((entry) => entry.data)

    it('logs when each yt-dlp step began, for a start that worked', async () => {
        mockSpawn.mockImplementationOnce(() => {
            const proc = makeFakeProc()
            setImmediate(() => {
                proc.stderr.emit(
                    'data',
                    Buffer.from(
                        '[youtube] Extracting URL: x\n[youtube] abc: Downloading webpage\n',
                    ),
                )
                proc.stderr.emit(
                    'data',
                    Buffer.from(
                        '[info] abc: Downloading 1 format(s): 251\n[download] Destination: -\n',
                    ),
                )
                proc.stdout.emit('data', Buffer.from('bytes'))
            })
            return proc
        })

        await streamViaYtDlp(validUrl)

        expect(attemptLogs()).toEqual([
            expect.objectContaining({
                outcome: 'ok',
                extractAtMs: expect.any(Number),
                webpageAtMs: expect.any(Number),
                formatAtMs: expect.any(Number),
                downloadAtMs: expect.any(Number),
                formatId: '251',
            }),
        ])
        expect(mockSpawn.mock.calls[0][1]).not.toContain('--quiet')
    })

    it('still retries with cookies when progress lines come before the sign-in error', async () => {
        readableCookies()
        script(`[youtube] abc123: Downloading webpage\n${SIGN_IN}`, 'ok')

        await expect(streamViaYtDlp(validUrl)).resolves.toBeDefined()

        expect(mockSpawn).toHaveBeenCalledTimes(2)
    })

    it('keeps SoundCloud downloads quiet', async () => {
        script('ok')
        await streamViaYtDlp('https://soundcloud.com/artist/song')
        expect(mockSpawn.mock.calls[0][1]).toContain('--quiet')
    })

    it('logs one timing line per YouTube attempt, with its kind and outcome', async () => {
        readableCookies()
        // Plays 1-2: plain:botcheck → cookies:ok (arms the fast-path shortcut).
        // Play 3: fast-path cookies:forbidden (clears shortcut).
        // Play 4: plain:forbidden → forbidden_retry:forbidden.
        await armFastPath()
        script(FORBIDDEN, FORBIDDEN, FORBIDDEN)

        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')

        const ms = expect.any(Number)
        const botcheckThenCookies = [
            {
                attempt: 'plain',
                outcome: 'botcheck',
                ms,
                timeoutMs: YTDLP_STREAM_START_TIMEOUT_MS,
            },
            {
                attempt: 'cookies',
                outcome: 'ok',
                ms,
                timeoutMs: YTDLP_COOKIES_STREAM_START_TIMEOUT_MS,
            },
        ]
        expect(attemptLogs()).toEqual([
            ...botcheckThenCookies,
            ...botcheckThenCookies,
            {
                attempt: 'cookies',
                outcome: 'forbidden',
                ms,
                timeoutMs: YTDLP_COOKIES_STREAM_START_TIMEOUT_MS,
            },
            {
                attempt: 'plain',
                outcome: 'forbidden',
                ms,
                timeoutMs: YTDLP_STREAM_START_TIMEOUT_MS,
            },
            {
                attempt: 'forbidden_retry',
                outcome: 'forbidden',
                ms,
                timeoutMs: YTDLP_STREAM_START_TIMEOUT_MS,
            },
        ])
    })

    it('does not log attempt timings for SoundCloud', async () => {
        script('ok')

        await streamViaYtDlp('https://soundcloud.com/artist/track')

        expect(attemptLogs()).toEqual([])
    })

    // ---------------------------------------------------------------------------
    // Fast-path: skip plain while bot-check is active (#2921). Since #3333
    // it takes two plain bot-checks within the window to arm it.
    // ---------------------------------------------------------------------------

    it('keeps trying plain after an isolated bot-check (#3333)', async () => {
        readableCookies()
        // Play 1: plain → bot-check → cookies → ok.
        script(SIGN_IN, 'ok')
        await streamViaYtDlp(validUrl)

        // Play 2: one bot-check is not enough to skip plain.
        script('ok')
        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(3)
        expect(spawnArgs(2)).not.toContain('--cookies')
    })

    it('skips the plain attempt after two bot-checks within the window', async () => {
        readableCookies()
        await armFastPath()

        // Play 3: shortcut armed → only one spawn (cookies), no plain.
        script('ok')
        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(5)
        expect(spawnArgs(4)).toContain('--cookies')
    })

    it('arms the shortcut on two bot-checks in a row, however far apart', async () => {
        readableCookies()
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            script(SIGN_IN, 'ok')
            await streamViaYtDlp(validUrl)

            jest.advanceTimersByTime(PLAIN_BOTCHECK_SKIP_WINDOW_MS)

            script(SIGN_IN, 'ok', 'ok')
            await streamViaYtDlp(validUrl)
            await streamViaYtDlp(validUrl)

            expect(mockSpawn).toHaveBeenCalledTimes(5)
            expect(spawnArgs(4)).toContain('--cookies')
        } finally {
            jest.useRealTimers()
        }
    })

    it('does not arm the shortcut when plain streamed between two bot-checks', async () => {
        readableCookies()
        script(SIGN_IN, 'ok', 'ok', SIGN_IN, 'ok', 'ok')
        for (let play = 0; play < 4; play += 1) await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(6)
        expect(spawnArgs(5)).not.toContain('--cookies')
    })

    it('waits longer after each refused re-check, up to the maximum', async () => {
        readableCookies()
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            await armFastPath()
            const waits = [1, 2, 4, 8, 8].map(
                (times) => times * PLAIN_BOTCHECK_SKIP_WINDOW_MS,
            )
            expect(waits.at(-1)).toBe(PLAIN_BOTCHECK_SKIP_MAX_MS)

            for (const wait of waits) {
                // Just before the wait ends: still cookies only.
                jest.advanceTimersByTime(wait - 1)
                mockSpawn.mockClear()
                script('ok')
                await streamViaYtDlp(validUrl)
                expect(spawnArgs(0)).toContain('--cookies')

                // At the end: plain is tried again, and refused.
                jest.advanceTimersByTime(1)
                mockSpawn.mockClear()
                script(SIGN_IN, 'ok')
                await streamViaYtDlp(validUrl)
                expect(spawnArgs(0)).not.toContain('--cookies')
            }
        } finally {
            jest.useRealTimers()
        }
    })

    it('counts bot-checks that ran at the same time as one refusal', async () => {
        readableCookies()
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            script(SIGN_IN, SIGN_IN, SIGN_IN, SIGN_IN, 'ok', 'ok', 'ok', 'ok')
            await Promise.all(
                [1, 2, 3, 4].map(async () => streamViaYtDlp(validUrl)),
            )

            jest.advanceTimersByTime(PLAIN_BOTCHECK_SKIP_WINDOW_MS)
            mockSpawn.mockClear()
            script('ok')
            await streamViaYtDlp(validUrl)

            expect(spawnArgs(0)).not.toContain('--cookies')
        } finally {
            jest.useRealTimers()
        }
    })

    it('a 403 from the fast-path cookies clears the shortcut and reverts to plain', async () => {
        readableCookies()
        await armFastPath()

        // Play 3: fast-path → cookies → 403 (clears shortcut).
        script(FORBIDDEN)
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')

        // Play 4: shortcut cleared → tries plain again (no --cookies on first spawn).
        script('ok')
        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(6)
        expect(spawnArgs(5)).not.toContain('--cookies')
    })

    it('a 403 from the fast-path cookies also forgets the earlier bot-checks', async () => {
        readableCookies()
        await armFastPath()
        script(FORBIDDEN)
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')

        // One more bot-check right after the reset must not re-arm the shortcut.
        script(SIGN_IN, 'ok', 'ok')
        await streamViaYtDlp(validUrl)
        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(8)
        expect(spawnArgs(7)).not.toContain('--cookies')
    })

    it('a 403 from the cookies retry also clears the shortcut it just armed', async () => {
        readableCookies()
        // Play 1: plain → bot-check → cookies → ok.
        // Play 2: plain → bot-check (arms the shortcut) → cookies → 403 (clears it).
        script(SIGN_IN, 'ok', SIGN_IN, FORBIDDEN)
        await streamViaYtDlp(validUrl)
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow('HTTP Error 403')

        // Play 3: shortcut cleared → plain first.
        script('ok')
        await streamViaYtDlp(validUrl)

        expect(mockSpawn).toHaveBeenCalledTimes(5)
        expect(spawnArgs(4)).not.toContain('--cookies')
    })

    it('reverts to plain after the bot-check window expires', async () => {
        readableCookies()
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            await armFastPath()

            // Advance past the 15-minute window.
            jest.advanceTimersByTime(PLAIN_BOTCHECK_SKIP_WINDOW_MS)

            script('ok')
            await streamViaYtDlp(validUrl)

            expect(mockSpawn).toHaveBeenCalledTimes(5)
            expect(spawnArgs(4)).not.toContain('--cookies')
        } finally {
            jest.useRealTimers()
        }
    })

    it('fast-path uses the cookies budget and does not open the block breaker on timeout', async () => {
        readableCookies()
        // Arm the shortcut.
        await armFastPath()

        const fastPathProc = makeFakeProc()
        mockSpawn.mockImplementationOnce(() => fastPathProc)
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            recordYtDlpSuccess()
            const promise = streamViaYtDlp(validUrl)
            jest.advanceTimersByTime(YTDLP_COOKIES_STREAM_START_TIMEOUT_MS)
            const err = await promise.catch((e: unknown) => e)
            expect(String(err)).toContain('timed out')

            recordYtDlpFailure(err, 1_000)
            recordYtDlpFailure(err, 2_000)
            expect(isYtDlpBlocked(2_000)).toBe(false)
            recordYtDlpSuccess()
        } finally {
            jest.useRealTimers()
        }
    })

    // 9 of 14 cookie retries timed out at 8s (2026-10-19 to 10-21): the
    // logged-in stream start needs its own, longer budget.
    it('gives the cookies retry its own budget, longer than the plain one', async () => {
        try {
            const { promise, cookiesProc, isSettled } =
                await startCookiesRetry()
            jest.advanceTimersByTime(YTDLP_STREAM_START_TIMEOUT_MS)
            await Promise.resolve()
            expect(isSettled()).toBe(false)
            expect(cookiesProc.kill).not.toHaveBeenCalled()

            jest.advanceTimersByTime(
                YTDLP_COOKIES_STREAM_START_TIMEOUT_MS -
                    YTDLP_STREAM_START_TIMEOUT_MS,
            )
            await expect(promise).rejects.toThrow('yt-dlp: timed out')
            expect(cookiesProc.kill).toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    // A cookies-retry timeout fed the breaker and switched YouTube off for
    // everyone on slow logged-in starts (52 exhausted vs 3 plays, 10-19/20).
    it('does not let a cookies-retry timeout open the block breaker', async () => {
        recordYtDlpSuccess()
        let error: unknown
        try {
            const { promise } = await startCookiesRetry()
            jest.advanceTimersByTime(YTDLP_COOKIES_STREAM_START_TIMEOUT_MS)
            error = await promise.catch((e: unknown) => e)
        } finally {
            jest.useRealTimers()
        }
        expect(String(error)).toContain('timed out')

        recordYtDlpFailure(error, 1_000)
        recordYtDlpFailure(error, 2_000)

        expect(isYtDlpBlocked(2_000)).toBe(false)
        recordYtDlpSuccess()
    })

    // Runs up to the spawn of the cookies retry. Leaves fake timers on
    // (except setImmediate, so the scripted sign-in failure still fires);
    // the caller restores real timers.
    it('keeps a caller budget longer than the cookies one on the retry', async () => {
        const longer = YTDLP_COOKIES_STREAM_START_TIMEOUT_MS + 5_000
        try {
            const { promise, isSettled } = await startCookiesRetry(longer)
            jest.advanceTimersByTime(YTDLP_COOKIES_STREAM_START_TIMEOUT_MS)
            await Promise.resolve()
            expect(isSettled()).toBe(false)

            jest.advanceTimersByTime(5_000)
            await expect(promise).rejects.toThrow('yt-dlp: timed out')
        } finally {
            jest.useRealTimers()
        }
    })

    // Prod 2026-10-21 to 10-24 (n=13 cookies retries, 0 timeouts at the 15s
    // ceiling): p99 10.6s, max 10.7s. Pins the budget above that max so a
    // regression to the 8s plain budget, or below the measured tail, fails.
    it('keeps the cookies budget above the measured p100 of a logged-in start', () => {
        expect(YTDLP_COOKIES_STREAM_START_TIMEOUT_MS).toBeGreaterThan(10_732)
    })

    async function startCookiesRetry(timeoutMs?: number) {
        readableCookies()
        script(SIGN_IN)
        const cookiesProc = makeFakeProc()
        mockSpawn.mockImplementationOnce(() => cookiesProc)
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        const promise = streamViaYtDlp(validUrl, timeoutMs)
        let settled = false
        promise.catch(() => undefined).finally(() => (settled = true))
        // Wait for the retry spawn itself rather than a fixed number of
        // ticks: under parallel jest load the async chain needs more turns.
        for (let i = 0; i < 1_000 && mockSpawn.mock.calls.length < 2; i++) {
            await new Promise((resolve) => setImmediate(resolve))
        }
        expect(mockSpawn).toHaveBeenCalledTimes(2)
        return { promise, cookiesProc, isSettled: () => settled }
    }
})

// ---------------------------------------------------------------------------
// streamViaYtDlp: po_token provider (ADR 2026-06-18 amendment 2026-10-21)
// ---------------------------------------------------------------------------

describe('streamViaYtDlp: po_token provider', () => {
    const youtubeUrl = 'https://www.youtube.com/watch?v=abc123'
    const providerUrl = 'http://bgutil-pot:4416'
    const originalEnv = process.env.YTDLP_POT_PROVIDER_URL
    const SIGN_IN =
        "ERROR: [youtube] abc123: Sign in to confirm you're not a bot\n"

    function procThat(outcome: 'ok' | string) {
        const proc = makeFakeProc()
        setImmediate(() => {
            if (outcome === 'ok') {
                proc.stdout.emit('data', Buffer.from('bytes'))
                return
            }
            proc.stderr.emit('data', Buffer.from(outcome))
            proc.emit('close', 1)
        })
        return proc
    }

    function script(...outcomes: Array<'ok' | string>) {
        for (const outcome of outcomes) {
            mockSpawn.mockImplementationOnce(() => procThat(outcome))
        }
    }

    const spawnArgs = (call: number) =>
        mockSpawn.mock.calls[call]?.[1] as string[]

    const potArgs = [
        '--plugin-dirs',
        '/opt/ytdlp-plugins',
        '--extractor-args',
        `youtubepot-bgutilhttp:base_url=${providerUrl}`,
    ]

    beforeEach(() => {
        __resetYtdlpPotLogStateForTests()
        __resetYtdlpCookiesLogStateForTests()
        __resetPlainBotCheckStateForTests()
        mockSpawn.mockReset()
        mockStatSync.mockReset()
        mockAccessSync.mockReset()
        mockInfoLog.mockReset()
        mockWarnLog.mockReset()
    })

    afterEach(() => {
        if (originalEnv === undefined) delete process.env.YTDLP_POT_PROVIDER_URL
        else process.env.YTDLP_POT_PROVIDER_URL = originalEnv
    })

    it('adds no plugin dir or extractor args when unset', async () => {
        delete process.env.YTDLP_POT_PROVIDER_URL
        script('ok')

        await streamViaYtDlp(youtubeUrl)

        expect(spawnArgs(0)).not.toContain('--plugin-dirs')
        expect(spawnArgs(0).join(' ')).not.toContain('youtubepot-bgutilhttp')
    })

    // Prod 2026-11-12: the default clients wait out a pre-roll ad before
    // googlevideo serves the stream (~5 s), so 60% of starts hit the 8 s
    // budget. visionos starts in ~2.5 s.
    //
    // #3170: listing default next to visionos is not a fallback. yt-dlp also
    // queries tv_samsung when visionos answers and then solves its JS
    // challenge in a fresh node process on every spawn. Measured in the prod
    // container: first byte 5.3 to 5.9 s with visionos,default against 2.0 to
    // 2.4 s with visionos alone.
    it('asks YouTube for the visionos client only on the plain attempt', async () => {
        delete process.env.YTDLP_POT_PROVIDER_URL
        script('ok')

        await streamViaYtDlp(youtubeUrl)

        const args = spawnArgs(0)
        const at = args.indexOf('youtube:player_client=visionos')
        expect(at).toBeGreaterThan(0)
        expect(args[at - 1]).toBe('--extractor-args')
        expect(args.join(' ')).not.toContain('visionos,default')
        expect(args[args.length - 1]).toBe(youtubeUrl)
    })

    it('keeps the 403 retry on the visionos client only', async () => {
        delete process.env.YTDLP_POT_PROVIDER_URL
        script(
            'ERROR: unable to download video data: HTTP Error 403: Forbidden\n',
            'ok',
        )

        await streamViaYtDlp(youtubeUrl)

        expect(spawnArgs(1)).toContain('youtube:player_client=visionos')
        expect(spawnArgs(1).join(' ')).not.toContain('visionos,default')
    })

    it('keeps the visionos client on the cookies retry', async () => {
        process.env.YTDLP_COOKIES_FILE = '/app/secrets/youtube-cookies.txt'
        mockStatSync.mockReturnValue({ isFile: () => true })
        mockAccessSync.mockReturnValue(undefined)
        script(SIGN_IN, 'ok')

        await streamViaYtDlp(youtubeUrl)

        expect(spawnArgs(1)).toContain('youtube:player_client=visionos,default')
        delete process.env.YTDLP_COOKIES_FILE
    })

    it('loads the plugin and passes the provider URL on a YouTube target', async () => {
        process.env.YTDLP_POT_PROVIDER_URL = providerUrl
        script('ok')

        await streamViaYtDlp(youtubeUrl)

        const args = spawnArgs(0)
        const at = args.indexOf('--plugin-dirs')
        expect(args.slice(at, at + potArgs.length)).toEqual(potArgs)
        // The URL stays the last argument.
        expect(args[args.length - 1]).toBe(youtubeUrl)
    })

    it('keeps the provider on the cookies retry too', async () => {
        process.env.YTDLP_POT_PROVIDER_URL = providerUrl
        process.env.YTDLP_COOKIES_FILE = '/app/secrets/youtube-cookies.txt'
        mockStatSync.mockReturnValue({ isFile: () => true })
        mockAccessSync.mockReturnValue(undefined)
        script(SIGN_IN, 'ok')

        await streamViaYtDlp(youtubeUrl)

        expect(spawnArgs(0)).toEqual(expect.arrayContaining(potArgs))
        expect(spawnArgs(1)).toEqual(expect.arrayContaining(potArgs))
        expect(spawnArgs(1)).toContain('--cookies')
        delete process.env.YTDLP_COOKIES_FILE
    })

    it('leaves SoundCloud through yt-dlp untouched', async () => {
        process.env.YTDLP_POT_PROVIDER_URL = providerUrl
        script('ok')

        await streamViaYtDlp('https://soundcloud.com/artist/track')

        expect(spawnArgs(0)).not.toContain('--plugin-dirs')
        expect(spawnArgs(0)).not.toContain('--extractor-args')
    })

    it.each([
        'bgutil-pot:4416',
        'file:///etc/passwd',
        'http://bgutil-pot:4416;other=1',
    ])('ignores a malformed provider URL (%s) and warns once', async (bad) => {
        process.env.YTDLP_POT_PROVIDER_URL = bad
        script('ok', 'ok')

        await streamViaYtDlp(youtubeUrl)
        await streamViaYtDlp(youtubeUrl)

        expect(spawnArgs(0)).not.toContain('--plugin-dirs')
        expect(spawnArgs(1)).not.toContain('--plugin-dirs')
        expect(mockWarnLog).toHaveBeenCalledTimes(1)
    })

    it('logs the configured provider once, by origin only', async () => {
        process.env.YTDLP_POT_PROVIDER_URL =
            'http://user:secret@bgutil-pot:4416'
        script('ok', 'ok')

        await streamViaYtDlp(youtubeUrl)
        await streamViaYtDlp(youtubeUrl)

        const potLogs = mockInfoLog.mock.calls.filter(
            ([entry]) =>
                (entry as { message: string }).message ===
                'Bridge: yt-dlp po_token provider configured',
        )
        expect(potLogs).toHaveLength(1)
        expect(JSON.stringify(potLogs[0])).not.toContain('secret')
    })
})

// ---------------------------------------------------------------------------
// streamViaYtDlp — process lifecycle
// ---------------------------------------------------------------------------

describe('streamViaYtDlp – process lifecycle', () => {
    const validUrl = 'https://www.youtube.com/watch?v=abc123'

    it.each([
        [
            (proc: FakeProc) => proc.emit('error', new Error('ENOENT yt-dlp')),
            'ENOENT yt-dlp',
        ],
        [
            (proc: FakeProc) => {
                proc.stderr.emit('data', Buffer.from('Video unavailable'))
                proc.emit('close', 1)
            },
            'yt-dlp exited with code 1 - Video unavailable',
        ],
        [
            (proc: FakeProc) => proc.emit('close', 2),
            'yt-dlp exited with code 2',
        ],
    ])('rejects on process error', async (emitFn, expectedError) => {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => emitFn(proc))
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(expectedError)
    })

    it('kills proc and rejects on timeout', async () => {
        jest.useFakeTimers()
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        // never emit stdout data — let the timeout fire
        const promise = streamViaYtDlp(validUrl)
        jest.advanceTimersByTime(YTDLP_STREAM_START_TIMEOUT_MS)
        await expect(promise).rejects.toThrow('yt-dlp: timed out')
        expect(proc.kill).toHaveBeenCalled()
        jest.useRealTimers()
    })

    // A skip destroys discord-player's ffmpeg transcoder, which only unpipes
    // the yt-dlp stream: yt-dlp then blocks on a full pipe and leaks (prod
    // OOM 2026-11-09).
    async function startedStream(proc: FakeProc) {
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => proc.stdout.emit('data', Buffer.from('audio')))
        return (await streamViaYtDlp(validUrl)) as PassThrough
    }
    const tick = () => new Promise((resolve) => setImmediate(resolve))

    it('kills yt-dlp once when the reader unpipes and goes away', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const reader = new PassThrough()
        stream.pipe(reader)
        await tick()
        stream.unpipe(reader)
        reader.destroy()
        await tick()
        await tick()
        expect(proc.kill).toHaveBeenCalledTimes(1)
        expect(stream.destroyed).toBe(true)
    })

    it('keeps yt-dlp alive while a paused reader applies backpressure', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const reader = new Writable({
            highWaterMark: 1,
            write: () => {
                // never calls back: a paused player
            },
        })
        stream.pipe(reader)
        for (let i = 0; i < 64; i++) proc.stdout.write(Buffer.alloc(1024))
        await tick()
        await tick()
        expect(stream.isPaused()).toBe(true)
        expect(proc.kill).not.toHaveBeenCalled()
    })

    // #3119: a playing stream sits in backpressure nearly all the time, so
    // it is already paused when a skip unpipes it and no 'pause' fires.
    it('kills yt-dlp when a reader under backpressure unpipes', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const reader = new Writable({
            highWaterMark: 1,
            write: () => {
                // never calls back: ffmpeg's stdin is full
            },
        })
        stream.pipe(reader)
        for (let i = 0; i < 64; i++) proc.stdout.write(Buffer.alloc(1024))
        await tick()
        await tick()
        expect(stream.isPaused()).toBe(true)
        expect(proc.kill).not.toHaveBeenCalled()
        stream.unpipe(reader)
        reader.destroy()
        await tick()
        await tick()
        expect(proc.kill).toHaveBeenCalledTimes(1)
        expect(stream.destroyed).toBe(true)
        expect(proc.stdout.destroyed).toBe(true)
    })

    // Prod 2026-11-28: discord-player's FFmpeg transcoder forwards unpipe and
    // drain to ffmpeg's stdio and never emits 'close', so a skip (SIGKILL on
    // ffmpeg) left the pipe in place and yt-dlp blocked for hours.
    it('kills yt-dlp when the transcoder process it pipes into exits', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const transcoderProcess = new EventEmitter()
        const transcoder = Object.assign(
            new Writable({
                highWaterMark: 1,
                write: () => {
                    // never calls back: ffmpeg's stdin is full
                },
            }),
            { process: transcoderProcess },
        )
        stream.pipe(transcoder)
        for (let i = 0; i < 64; i++) proc.stdout.write(Buffer.alloc(1024))
        await tick()
        expect(proc.kill).not.toHaveBeenCalled()
        transcoderProcess.emit('exit', null, 'SIGKILL')
        await tick()
        expect(proc.kill).toHaveBeenCalledTimes(1)
        expect(stream.destroyed).toBe(true)
    })

    it('does not kill a yt-dlp that finished before its transcoder exits', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const transcoderProcess = new EventEmitter()
        const transcoder = Object.assign(new PassThrough(), {
            process: transcoderProcess,
        })
        stream.pipe(transcoder)
        proc.emit('exit', 0)
        proc.emit('close', 0)
        proc.stdout.end()
        await tick()
        transcoderProcess.emit('exit', 0, null)
        transcoder.destroy()
        await tick()
        expect(proc.kill).not.toHaveBeenCalled()
    })

    it('kills yt-dlp when the reader it pipes into closes', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        const reader = new Writable({
            highWaterMark: 1,
            write: () => {
                // never calls back
            },
        })
        stream.pipe(reader)
        for (let i = 0; i < 64; i++) proc.stdout.write(Buffer.alloc(1024))
        await tick()
        reader.emit('close')
        await tick()
        expect(proc.kill).toHaveBeenCalledTimes(1)
    })

    // #3119: a track skipped while its stream was still resolving gets a
    // stream nobody ever reads, so it never pauses or closes.
    it('kills yt-dlp when nobody starts reading the stream', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            jest.advanceTimersByTime(YTDLP_UNREAD_STREAM_GRACE_MS)
            expect(proc.kill).toHaveBeenCalledTimes(1)
            expect(stream.destroyed).toBe(true)
        } finally {
            jest.useRealTimers()
        }
    })

    it('keeps yt-dlp alive when a reader attached within the grace period', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.pipe(new PassThrough())
            jest.advanceTimersByTime(YTDLP_UNREAD_STREAM_GRACE_MS)
            expect(proc.kill).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    // Prod 2026-11-28: 6 children blocked on a full stdout for hours, with a
    // reader still attached but no longer pulling, led to two OOM kills.
    it('kills yt-dlp and ends the stream when its output stalls', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.on('data', () => undefined)
            stream.pause()
            const ended = jest.fn()
            stream.once('end', ended)
            jest.advanceTimersByTime(YTDLP_STALLED_STREAM_KILL_MS)
            expect(proc.kill).toHaveBeenCalledTimes(1)
            stream.resume()
            await tick()
            expect(ended).toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    // Prod 2026-12-22: a 24/7 call emptied for 15 minutes, and the song was
    // cut for the people who came back.
    async function pausedStream(
        proc: ReturnType<typeof makeFakeProc>,
        bytes: number,
    ) {
        const stream = await startedStream(proc)
        const read: Buffer[] = []
        stream.on('data', (chunk: Buffer) => read.push(chunk))
        stream.pause()
        const sent = Buffer.alloc(bytes, 'abcdefg')
        for (let at = 0; at < bytes; at += 64 * 1024) {
            proc.stdout.write(sent.subarray(at, at + 64 * 1024))
        }
        await tick()
        return { stream, read, sent }
    }

    it('keeps the rest of a paused track, so it plays to its end', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const { stream, read, sent } = await pausedStream(proc, 1024 * 1024)
            expect(proc.stdout.writableLength).toBeGreaterThan(0)
            jest.advanceTimersByTime(YTDLP_PAUSED_STREAM_BUFFER_MS)
            await tick()
            // yt-dlp got rid of everything, so it can exit.
            expect(proc.stdout.writableLength).toBe(0)
            proc.stdout.end()
            await tick()
            jest.advanceTimersByTime(YTDLP_STALLED_STREAM_KILL_MS)
            expect(proc.kill).not.toHaveBeenCalled()

            const ended = new Promise((resolve) => stream.once('end', resolve))
            stream.resume()
            await ended
            expect(Buffer.concat(read).subarray(-sent.length)).toEqual(sent)
        } finally {
            jest.useRealTimers()
        }
    })

    it('keeps each piece once when the download itself goes quiet', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const { stream, read, sent } = await pausedStream(proc, 256 * 1024)
            jest.advanceTimersByTime(YTDLP_PAUSED_STREAM_BUFFER_MS)
            await tick()
            jest.advanceTimersByTime(YTDLP_PAUSED_STREAM_BUFFER_MS)
            const late = Buffer.from('the last bytes')
            proc.stdout.end(late)
            await tick()

            const ended = new Promise((resolve) => stream.once('end', resolve))
            stream.resume()
            await ended
            const all = Buffer.concat([sent, late])
            expect(Buffer.concat(read).subarray(-all.length)).toEqual(all)
        } finally {
            jest.useRealTimers()
        }
    })

    it('stops buffering a long paused track at the cap and loses nothing', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const { stream, read, sent } = await pausedStream(
                proc,
                YTDLP_PAUSED_STREAM_BUFFER_BYTES * 2,
            )
            jest.advanceTimersByTime(YTDLP_PAUSED_STREAM_BUFFER_MS)
            await tick()
            await tick()
            expect(stream.writableLength).toBeGreaterThanOrEqual(
                YTDLP_PAUSED_STREAM_BUFFER_BYTES,
            )
            expect(stream.writableLength).toBeLessThan(
                YTDLP_PAUSED_STREAM_BUFFER_BYTES * 1.1,
            )
            expect(proc.stdout.writableLength).toBeGreaterThan(0)

            const ended = new Promise((resolve) => stream.once('end', resolve))
            proc.stdout.end()
            stream.resume()
            await ended
            expect(Buffer.concat(read).subarray(-sent.length)).toEqual(sent)
        } finally {
            jest.useRealTimers()
        }
    })

    it('still stops a long paused track nobody comes back to', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            await pausedStream(proc, YTDLP_PAUSED_STREAM_BUFFER_BYTES * 2)
            jest.advanceTimersByTime(YTDLP_PAUSED_STREAM_BUFFER_MS)
            await tick()
            await tick()
            jest.advanceTimersByTime(YTDLP_STALLED_STREAM_KILL_MS)
            expect(proc.kill).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('keeps yt-dlp alive while its output keeps flowing', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.on('data', () => undefined)
            for (let i = 0; i < 4; i++) {
                jest.advanceTimersByTime(YTDLP_STALLED_STREAM_KILL_MS / 2)
                proc.stdout.write(Buffer.from('audio'))
                await tick()
            }
            expect(proc.kill).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('does not kill a yt-dlp that already finished', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.on('data', () => undefined)
            proc.emit('exit', 0)
            proc.stdout.end()
            await tick()
            jest.advanceTimersByTime(YTDLP_STALLED_STREAM_KILL_MS)
            expect(proc.kill).not.toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('escalates to SIGKILL when yt-dlp ignores the first signal', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.destroy()
            await tick()
            expect(proc.kill).toHaveBeenCalledTimes(1)
            jest.advanceTimersByTime(YTDLP_KILL_ESCALATION_MS)
            expect(proc.kill).toHaveBeenLastCalledWith('SIGKILL')
        } finally {
            jest.useRealTimers()
        }
    })

    it('does not SIGKILL a yt-dlp that exited after the first signal', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            stream.destroy()
            await tick()
            proc.emit('exit', null, 'SIGTERM')
            jest.advanceTimersByTime(YTDLP_KILL_ESCALATION_MS)
            expect(proc.kill).toHaveBeenCalledTimes(1)
        } finally {
            jest.useRealTimers()
        }
    })

    it('escalates to SIGKILL after a start timeout too', async () => {
        jest.useFakeTimers()
        try {
            const proc = makeFakeProc()
            mockSpawn.mockReturnValue(proc)
            const promise = streamViaYtDlp(validUrl)
            jest.advanceTimersByTime(YTDLP_STREAM_START_TIMEOUT_MS)
            await expect(promise).rejects.toThrow('yt-dlp: timed out')
            jest.advanceTimersByTime(YTDLP_KILL_ESCALATION_MS)
            expect(proc.kill).toHaveBeenLastCalledWith('SIGKILL')
        } finally {
            jest.useRealTimers()
        }
    })

    it('tracks live yt-dlp children in a gauge', async () => {
        const proc = makeFakeProc()
        const before = (await ytdlpLiveProcesses.get()).values[0]?.value ?? 0
        await startedStream(proc)
        expect((await ytdlpLiveProcesses.get()).values[0]?.value).toBe(
            before + 1,
        )
        proc.emit('exit', 0)
        proc.emit('close', 0)
        expect((await ytdlpLiveProcesses.get()).values[0]?.value).toBe(before)
    })

    it('kills yt-dlp when the stream is destroyed', async () => {
        const proc = makeFakeProc()
        const stream = await startedStream(proc)
        stream.destroy()
        await tick()
        expect(proc.kill).toHaveBeenCalledTimes(1)
    })

    it.each(['exit', 'close'])(
        'does not kill a yt-dlp after its %s event',
        async (event) => {
            const proc = makeFakeProc()
            const stream = await startedStream(proc)
            proc.emit(event, 0)
            stream.destroy()
            await tick()
            expect(proc.kill).not.toHaveBeenCalled()
        },
    )

    // #2141: the prior 6s budget was below the measured p100 with cookies
    // (the live prod path), killing 16.8% of healthy resolutions. Pins the
    // raised constant so a future regression back to a too-short value fails.
    it('uses the raised #2141 timeout constant, not the old 6s budget', () => {
        expect(YTDLP_STREAM_START_TIMEOUT_MS).toBeGreaterThan(6_000)
    })
})

// ---------------------------------------------------------------------------
// streamViaYtDlpSearch
// ---------------------------------------------------------------------------

describe('streamViaYtDlpSearch', () => {
    it.each(['', '   '])('rejects on empty/whitespace: %p', async (query) => {
        await expect(streamViaYtDlpSearch(query)).rejects.toThrow(
            'yt-dlp search: empty query',
        )
    })
})

// ---------------------------------------------------------------------------
// searchYtDlpCandidates
// ---------------------------------------------------------------------------

describe('searchYtDlpCandidates', () => {
    function procPrinting(stdout: string, code = 0, stderr = '') {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValueOnce(proc)
        setImmediate(() => {
            if (stdout) proc.stdout.emit('data', Buffer.from(stdout))
            if (stderr) proc.stderr.emit('data', Buffer.from(stderr))
            proc.emit('close', code)
        })
        return proc
    }

    beforeEach(() => {
        mockSpawn.mockReset()
    })

    it.each(['', '   '])('rejects on empty/whitespace: %p', async (query) => {
        await expect(searchYtDlpCandidates(query)).rejects.toThrow(
            'yt-dlp search: empty query',
        )
        expect(mockSpawn).not.toHaveBeenCalled()
    })

    it('runs a flat ytsearch5 that prints one JSON line per hit', async () => {
        procPrinting('')
        await searchYtDlpCandidates('some song')
        const args = mockSpawn.mock.calls[0][1] as string[]
        expect(args).toContain('--flat-playlist')
        expect(args).not.toContain('-o')
        expect(args.at(-1)).toBe('ytsearch5:some song')
    })

    it('parses id, title, channel and duration of each hit', async () => {
        procPrinting(
            [
                '{"id": "a1", "title": "Song", "channel": "Artist - Topic", "duration": 201}',
                '{"id": "b2", "title": "Song (Live)", "channel": "Radio X", "duration": null}',
                'not json',
                '{"title": "no id"}',
                '',
            ].join('\n'),
        )
        await expect(searchYtDlpCandidates('song')).resolves.toEqual([
            {
                id: 'a1',
                title: 'Song',
                channel: 'Artist - Topic',
                durationSec: 201,
            },
            {
                id: 'b2',
                title: 'Song (Live)',
                channel: 'Radio X',
                durationSec: null,
            },
        ])
    })

    it('resolves [] when the search has no hits', async () => {
        procPrinting('')
        await expect(searchYtDlpCandidates('nothing')).resolves.toEqual([])
    })

    it('rejects with the first stderr line on a non-zero exit', async () => {
        procPrinting('', 1, 'ERROR: HTTP Error 403: Forbidden\nmore')
        await expect(searchYtDlpCandidates('song')).rejects.toThrow(
            'yt-dlp exited with code 1 - ERROR: HTTP Error 403: Forbidden',
        )
    })

    it('rejects instead of resolving partial output when killed by a signal', async () => {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValueOnce(proc)
        setImmediate(() => {
            proc.stdout.emit(
                'data',
                Buffer.from('{"id": "a1", "title": "Song", "duration": 201}\n'),
            )
            proc.emit('close', null, 'SIGKILL')
        })
        await expect(searchYtDlpCandidates('song')).rejects.toThrow(
            'yt-dlp exited with signal SIGKILL',
        )
    })

    it('kills the process and rejects as a timeout past its budget', async () => {
        jest.useFakeTimers()
        try {
            const proc = makeFakeProc()
            mockSpawn.mockReturnValueOnce(proc)
            const pending = searchYtDlpCandidates('slow')
            jest.advanceTimersByTime(YTDLP_SEARCH_RESOLVE_TIMEOUT_MS)
            await expect(pending).rejects.toThrow('timed out')
            expect(proc.kill).toHaveBeenCalled()
        } finally {
            jest.useRealTimers()
        }
    })

    it('keeps the search inside the stream-start budget', () => {
        expect(YTDLP_SEARCH_RESOLVE_TIMEOUT_MS).toBeLessThan(
            YTDLP_STREAM_START_TIMEOUT_MS,
        )
    })
})

// ---------------------------------------------------------------------------
// HOSTED_YOUTUBE_ENABLED = false (#2475 follow-up)
// ---------------------------------------------------------------------------

describe('HOSTED_YOUTUBE_ENABLED = false', () => {
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED
    const validUrl = 'https://www.youtube.com/watch?v=abc123'

    beforeEach(() => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'false'
    })

    afterEach(() => {
        if (originalEnv === undefined) {
            delete process.env.HOSTED_YOUTUBE_ENABLED
        } else {
            process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
        }
    })

    it('streamViaYtDlp rejects without spawning yt-dlp', async () => {
        await expect(streamViaYtDlp(validUrl)).rejects.toThrow(
            'YouTube disabled',
        )
        expect(mockSpawn).not.toHaveBeenCalled()
    })

    it('streamViaYtDlpSearch rejects without spawning yt-dlp', async () => {
        await expect(streamViaYtDlpSearch('some song')).rejects.toThrow(
            'YouTube disabled',
        )
        expect(mockSpawn).not.toHaveBeenCalled()
    })

    it('searchYtDlpCandidates rejects without spawning yt-dlp', async () => {
        mockSpawn.mockClear()
        await expect(searchYtDlpCandidates('some song')).rejects.toThrow(
            'YouTube disabled',
        )
        expect(mockSpawn).not.toHaveBeenCalled()
    })

    // The kill switch is YouTube-only: this function also streams the
    // allowlisted SoundCloud domains via yt-dlp, and that has nothing to do
    // with YouTube being disabled.
    it('still spawns yt-dlp for a SoundCloud URL', async () => {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => proc.stdout.emit('data', Buffer.from('bytes')))
        await expect(
            streamViaYtDlp('https://soundcloud.com/artist/track'),
        ).resolves.toBeDefined()
        expect(mockSpawn).toHaveBeenCalled()
    })
})

describe('streamViaYtDlp: stream start budget (#2927)', () => {
    const youtubeUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
    const originalEnv = process.env.HOSTED_YOUTUBE_ENABLED

    afterEach(() => {
        if (originalEnv === undefined) {
            delete process.env.HOSTED_YOUTUBE_ENABLED
        } else {
            process.env.HOSTED_YOUTUBE_ENABLED = originalEnv
        }
    })

    beforeEach(() => {
        process.env.HOSTED_YOUTUBE_ENABLED = 'true'
        mockSpawn.mockReset()
        mockInfoLog.mockReset()
        __resetPlainBotCheckStateForTests()
        recordYtDlpSuccess()
    })

    it('counts a slow spawn against the budget and logs spawn time and timer lag', async () => {
        jest.useFakeTimers({ doNotFake: ['setImmediate'] })
        try {
            const proc = makeFakeProc()
            mockSpawn.mockImplementationOnce(() => {
                // spawn() is synchronous: a loaded host blocked it ~1.9 s.
                // No timer is armed yet, so this only moves both clocks.
                jest.advanceTimersByTime(1_900)
                return proc
            })

            const attempt = streamViaYtDlp(youtubeUrl)
            const settled = attempt.catch((error: unknown) => error)

            await jest.advanceTimersByTimeAsync(
                YTDLP_STREAM_START_TIMEOUT_MS - 1_900,
            )

            const error = await settled
            expect(error).toBeInstanceOf(Error)
            expect((error as Error).message).toContain('timed out')
            expect(proc.kill).toHaveBeenCalled()
            expect(mockInfoLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Bridge: yt-dlp attempt',
                    data: expect.objectContaining({
                        outcome: 'timeout',
                        ms: YTDLP_STREAM_START_TIMEOUT_MS,
                        spawnMs: 1_900,
                        timerLagMs: 0,
                    }),
                }),
            )
        } finally {
            jest.useRealTimers()
        }
    })
})

describe('streamViaYtDlp: a download that fails after the song started', () => {
    beforeEach(() => mockWarnLog.mockClear())

    async function playing() {
        const proc = makeFakeProc()
        mockSpawn.mockReturnValue(proc)
        setImmediate(() => proc.stdout.emit('data', Buffer.from('bytes')))
        const stream = await streamViaYtDlp('https://youtu.be/x')
        return { proc, stream }
    }

    it('is logged with the reason', async () => {
        const { proc } = await playing()
        proc.stderr.emit('data', Buffer.from('x'.repeat(5_000) + '\n'))
        proc.stderr.emit('data', Buffer.from('ERROR: unable to download'))
        proc.stderr.emit('data', Buffer.from(' video data: HTTP Error 403'))
        proc.emit('close', 1, null)

        expect(mockWarnLog).toHaveBeenCalledWith({
            message: 'yt-dlp: download failed after the song started',
            data: {
                url: 'https://youtu.be/x',
                code: 1,
                signal: null,
                downloadingMs: expect.any(Number),
                reason: 'ERROR: unable to download video data: HTTP Error 403',
            },
        })
    })

    it('is not a song that ended or that we stopped', async () => {
        const ended = await playing()
        ended.proc.emit('close', 0, null)

        const skipped = await playing()
        skipped.stream.destroy()
        await new Promise((resolve) => setImmediate(resolve))
        expect(skipped.proc.kill).toHaveBeenCalled()
        skipped.proc.emit('close', null, 'SIGTERM')

        expect(mockWarnLog).not.toHaveBeenCalled()
    })
})
