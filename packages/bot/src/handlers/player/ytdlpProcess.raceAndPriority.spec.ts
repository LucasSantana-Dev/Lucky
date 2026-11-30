import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import type { Readable } from 'stream'

const mockSpawn = jest.fn()
const mockSetPriority = jest.fn()

jest.mock('node:child_process', () => ({
    spawn: (...args: unknown[]) => mockSpawn(...args),
}))
jest.mock('node:os', () => ({
    ...jest.requireActual('node:os'),
    setPriority: (...args: unknown[]) => mockSetPriority(...args),
}))
jest.mock('node:fs', () => ({
    statSync: jest.fn(),
    accessSync: jest.fn(),
    mkdtempSync: (prefix: string) => `${prefix}XXXXXX`,
    rmSync: jest.fn(),
    constants: { R_OK: 4 },
}))
jest.mock('@lucky/shared/utils', () => ({
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    debugLog: jest.fn(),
}))

import {
    YTDLP_NICENESS,
    searchYtDlpCandidates,
    streamViaYtDlp,
} from './ytdlpProcess'
import { RaceLostError, raceStreams } from './bridgeRace'

type FakeProc = EventEmitter & {
    pid?: number
    stdout: PassThrough
    stderr: PassThrough
    kill: jest.Mock
}

const fakeProcs: FakeProc[] = []
afterEach(() => {
    for (const proc of fakeProcs.splice(0)) proc.emit('exit', null, null)
    jest.clearAllMocks()
})

function makeFakeProc(pid?: number): FakeProc {
    const proc = new EventEmitter() as FakeProc
    fakeProcs.push(proc)
    proc.pid = pid
    proc.stdout = new PassThrough()
    proc.stderr = new PassThrough()
    proc.kill = jest.fn()
    return proc
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

const URL = 'https://www.youtube.com/watch?v=abc'

describe('yt-dlp priority', () => {
    it('lowers the priority of every yt-dlp child', async () => {
        const proc = makeFakeProc(4242)
        mockSpawn.mockReturnValue(proc)
        const stream = streamViaYtDlp(URL)
        proc.stdout.emit('data', Buffer.from('bytes'))
        await stream

        expect(mockSetPriority).toHaveBeenCalledWith(4242, YTDLP_NICENESS)
    })

    it('still streams when the priority cannot be changed', async () => {
        mockSetPriority.mockImplementationOnce(() => {
            throw new Error('EACCES')
        })
        const proc = makeFakeProc(4243)
        mockSpawn.mockReturnValue(proc)
        const stream = streamViaYtDlp(URL)
        proc.stdout.emit('data', Buffer.from('bytes'))

        await expect(stream).resolves.toBeDefined()
    })
})

describe('yt-dlp in a bridge race', () => {
    it('kills a losing stream start as soon as the other arm wins', async () => {
        const proc = makeFakeProc(1)
        mockSpawn.mockReturnValue(proc)
        let loserOutcome: unknown
        const winner = new PassThrough()

        const result = raceStreams([
            {
                name: 'yt-dlp',
                run: () =>
                    streamViaYtDlp(URL).catch((error: unknown) => {
                        loserOutcome = error
                        return null
                    }),
            },
            { name: 'soundcloud', run: async () => winner as Readable },
        ])

        await expect(result).resolves.toBe(winner)
        await flush()
        expect(proc.kill).toHaveBeenCalled()
        expect(loserOutcome).toBeInstanceOf(RaceLostError)
    })

    it('does not spawn at all once the race is lost', async () => {
        const winner = new PassThrough()
        let release!: () => void
        const gate = new Promise<void>((resolve) => {
            release = resolve
        })
        let loserOutcome: unknown

        const result = raceStreams([
            {
                name: 'yt-dlp',
                run: async () => {
                    await gate
                    return streamViaYtDlp(URL).catch((error: unknown) => {
                        loserOutcome = error
                        return null
                    })
                },
            },
            { name: 'soundcloud', run: async () => winner as Readable },
        ])
        await expect(result).resolves.toBe(winner)
        release()
        await flush()

        expect(mockSpawn).not.toHaveBeenCalled()
        expect(loserOutcome).toBeInstanceOf(RaceLostError)
    })

    it('kills a losing search', async () => {
        const proc = makeFakeProc(2)
        mockSpawn.mockReturnValue(proc)
        let loserOutcome: unknown
        const winner = new PassThrough()

        const result = raceStreams([
            {
                name: 'yt-dlp',
                run: () =>
                    searchYtDlpCandidates('song artist').then(
                        () => null,
                        (error: unknown) => {
                            loserOutcome = error
                            return null
                        },
                    ),
            },
            { name: 'soundcloud', run: async () => winner as Readable },
        ])

        await expect(result).resolves.toBe(winner)
        await flush()
        expect(proc.kill).toHaveBeenCalled()
        expect(loserOutcome).toBeInstanceOf(RaceLostError)
    })

    it('leaves the winning stream alone', async () => {
        const proc = makeFakeProc(3)
        mockSpawn.mockReturnValue(proc)
        const result = raceStreams([
            { name: 'yt-dlp', run: () => streamViaYtDlp(URL) },
            { name: 'soundcloud', run: () => new Promise(() => {}) },
        ])
        proc.stdout.emit('data', Buffer.from('bytes'))

        const stream = await result
        expect(stream).toBeDefined()
        expect(proc.kill).not.toHaveBeenCalled()
    })
})
