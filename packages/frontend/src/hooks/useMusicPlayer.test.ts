import { describe, test, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import {
    SESSION_CHECK_AFTER_FAILURES,
    SIGNED_OUT_RETRY_DELAY,
    useMusicPlayer,
} from './useMusicPlayer'
import type { QueueState } from '@/types'

type SendCommand = (
    action: () => Promise<unknown>,
    optimistic?: Partial<QueueState>,
    actionKey?: string,
) => Promise<boolean | undefined> | undefined

const mockCreateSSEConnection = vi.fn()
const mockGetState = vi.fn()
const mockCheckStatus = vi.fn()
let sendCommand: SendCommand

const mockMusicCommands = {
    play: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
    skip: vi.fn(),
    stop: vi.fn(),
    setVolume: vi.fn(),
    shuffle: vi.fn(),
    setRepeatMode: vi.fn(),
    seek: vi.fn(),
    removeTrack: vi.fn(),
    moveTrack: vi.fn(),
    clearQueue: vi.fn(),
    importPlaylist: vi.fn(),
}

vi.mock('@/services/api', () => ({
    api: {
        music: {
            createSSEConnection: (...args: unknown[]) =>
                mockCreateSSEConnection(...args),
            getState: (...args: unknown[]) => mockGetState(...args),
        },
        auth: {
            checkStatus: (...args: unknown[]) => mockCheckStatus(...args),
        },
    },
}))

vi.mock('./useMusicCommands', () => ({
    useMusicCommands: (
        _guildId: string | undefined,
        nextSendCommand: SendCommand,
    ) => {
        sendCommand = nextSendCommand
        return mockMusicCommands
    },
}))

function makeState(guildId: string, volume = 50): QueueState {
    return {
        guildId,
        currentTrack: null,
        tracks: [],
        isPlaying: false,
        isPaused: false,
        volume,
        repeatMode: 'off',
        shuffled: false,
        position: 0,
        voiceChannelId: null,
        voiceChannelName: null,
        timestamp: 0,
    }
}

function createDeferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason?: unknown) => void
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
        resolve = resolvePromise
        reject = rejectPromise
    })
    return { promise, resolve, reject }
}

function makeMockSSE() {
    const listeners: {
        onopen?: () => void
        onmessage?: (e: { data: string }) => void
        onerror?: () => void
    } = {}
    const sse = {
        close: vi.fn(),
        set onopen(fn: (() => void) | null) {
            if (fn) listeners.onopen = fn
        },
        set onmessage(fn: ((e: { data: string }) => void) | null) {
            if (fn) listeners.onmessage = fn
        },
        set onerror(fn: (() => void) | null) {
            if (fn) listeners.onerror = fn
        },
        trigger: listeners,
    }
    return { sse, listeners }
}

describe('useMusicPlayer', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.useRealTimers()
        mockGetState.mockReset()
        mockGetState.mockResolvedValue({ data: makeState('g1') })
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    test('returns empty state when guildId is undefined', () => {
        mockCreateSSEConnection.mockReturnValue({
            close: vi.fn(),
            onopen: null,
            onmessage: null,
            onerror: null,
        })
        const { result } = renderHook(() => useMusicPlayer(undefined))
        expect(result.current.state.guildId).toBe('')
        expect(result.current.isConnected).toBe(false)
    })

    test('creates SSE connection when guildId is provided', () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        renderHook(() => useMusicPlayer('guild-1'))

        expect(mockCreateSSEConnection).toHaveBeenCalledWith('guild-1')
    })

    test('sets isConnected true when SSE opens', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        act(() => {
            listeners.onopen?.()
        })

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true)
        })
    })

    test('updates state when SSE message received', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        const newState = {
            guildId: 'guild-1',
            isPlaying: true,
            tracks: [],
            currentTrack: null,
            isPaused: false,
            volume: 80,
            repeatMode: 'off',
            shuffled: false,
            position: 0,
            voiceChannelId: null,
            voiceChannelName: null,
            timestamp: 1,
        }

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        act(() => {
            listeners.onmessage?.({ data: JSON.stringify(newState) })
        })

        await waitFor(() => {
            expect(result.current.state.volume).toBe(80)
        })
        expect(result.current.lastStateUpdate).toEqual(expect.any(Number))
    })

    test('sets lastStateUpdate from initial REST state', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        const restState = {
            guildId: 'guild-1',
            isPlaying: true,
            tracks: [],
            currentTrack: null,
            isPaused: false,
            volume: 60,
            repeatMode: 'off',
            shuffled: false,
            position: 0,
            voiceChannelId: null,
            voiceChannelName: null,
            timestamp: 0,
        }
        mockGetState.mockResolvedValue({ data: restState })

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        await waitFor(() => {
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number))
        })
    })

    test('ignores malformed SSE messages gracefully', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        const volumeBefore = result.current.state.volume

        act(() => {
            listeners.onmessage?.({ data: 'not-json' })
        })

        expect(result.current.state.volume).toBe(volumeBefore)
    })

    test('heartbeat payload refreshes lastStateUpdate without changing state', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        const volumeBefore = result.current.state.volume
        const before = result.current.lastStateUpdate

        act(() => {
            listeners.onmessage?.({
                data: JSON.stringify({ type: 'heartbeat' }),
            })
        })

        expect(result.current.state.volume).toBe(volumeBefore)
        expect(result.current.lastStateUpdate).toEqual(expect.any(Number))
        if (before !== null) {
            expect(result.current.lastStateUpdate).toBeGreaterThanOrEqual(
                before,
            )
        }
    })

    test('sets isConnected false and calls close on SSE error', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        act(() => {
            listeners.onopen?.()
        })

        await waitFor(() => {
            expect(result.current.isConnected).toBe(true)
        })

        act(() => {
            listeners.onerror?.()
        })

        await waitFor(() => {
            expect(result.current.isConnected).toBe(false)
        })
        expect(sse.close).toHaveBeenCalled()
    })

    async function failStreamUntilSessionCheck() {
        const streams = Array.from(
            { length: SESSION_CHECK_AFTER_FAILURES + 1 },
            () => makeMockSSE(),
        )
        for (const { sse } of streams) {
            mockCreateSSEConnection.mockReturnValueOnce(sse)
        }
        renderHook(() => useMusicPlayer('guild-1'))
        for (let i = 0; i < SESSION_CHECK_AFTER_FAILURES - 1; i++) {
            act(() => {
                streams[i].listeners.onerror?.()
            })
            await act(async () => {
                await vi.advanceTimersByTimeAsync(60_000)
            })
        }
        expect(mockCheckStatus).not.toHaveBeenCalled()
        await act(async () => {
            streams[SESSION_CHECK_AFTER_FAILURES - 1].listeners.onerror?.()
        })
        expect(mockCheckStatus).toHaveBeenCalledTimes(1)
    }

    test('a stream refused for a lapsed session stops retrying until the tab is seen', async () => {
        vi.useFakeTimers()
        mockCheckStatus.mockResolvedValue({ data: { authenticated: false } })

        await failStreamUntilSessionCheck()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(SIGNED_OUT_RETRY_DELAY - 1_000)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES,
        )

        act(() => {
            window.dispatchEvent(new Event('focus'))
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES + 1,
        )
        // The rare signed-out retry was dropped when the tab reconnected.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(2_000)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES + 1,
        )
    })

    test('a signed-out tab nobody looks at retries only every few minutes', async () => {
        vi.useFakeTimers()
        mockCheckStatus.mockResolvedValue({ data: { authenticated: false } })

        await failStreamUntilSessionCheck()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(SIGNED_OUT_RETRY_DELAY)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES + 1,
        )
    })

    test('a failed session check keeps the usual backoff', async () => {
        vi.useFakeTimers()
        mockCheckStatus.mockRejectedValue(new Error('network down'))

        await failStreamUntilSessionCheck()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES + 1,
        )
    })

    test('a failing stream with a live session keeps retrying', async () => {
        vi.useFakeTimers()
        mockCheckStatus.mockResolvedValue({ data: { authenticated: true } })

        await failStreamUntilSessionCheck()
        await act(async () => {
            await vi.advanceTimersByTimeAsync(60_000)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(
            SESSION_CHECK_AFTER_FAILURES + 1,
        )
    })

    test('a replaced stream waits for the tab to be seen before reconnecting', async () => {
        vi.useFakeTimers()
        const first = makeMockSSE()
        const second = makeMockSSE()
        mockCreateSSEConnection
            .mockReturnValueOnce(first.sse)
            .mockReturnValueOnce(second.sse)

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        act(() => {
            first.listeners.onopen?.()
        })
        expect(result.current.isConnected).toBe(true)

        act(() => {
            first.listeners.onmessage?.({
                data: JSON.stringify({ type: 'replaced' }),
            })
        })
        expect(first.sse.close).toHaveBeenCalled()
        expect(result.current.isConnected).toBe(false)

        // No backoff retry: it would push out the newer page's stream.
        act(() => {
            vi.advanceTimersByTime(60_000)
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(1)

        act(() => {
            window.dispatchEvent(new Event('focus'))
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(2)

        // A second focus while connected does not open another stream.
        act(() => {
            window.dispatchEvent(new Event('focus'))
        })
        expect(mockCreateSSEConnection).toHaveBeenCalledTimes(2)
    })

    test('does not update state after unmount (cancelled flag)', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result, unmount } = renderHook(() => useMusicPlayer('guild-1'))

        unmount()

        act(() => {
            listeners.onopen?.()
        })

        expect(result.current.isConnected).toBe(false)
    })

    test('does not process SSE message after unmount', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { result, unmount } = renderHook(() => useMusicPlayer('guild-1'))
        const stateBefore = result.current.state

        unmount()

        act(() => {
            listeners.onmessage?.({
                data: JSON.stringify({ ...stateBefore, volume: 99 }),
            })
        })

        expect(result.current.state.volume).not.toBe(99)
    })

    test('closes SSE connection on unmount', () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)

        const { unmount } = renderHook(() => useMusicPlayer('guild-1'))

        unmount()

        expect(sse.close).toHaveBeenCalled()
    })

    test('fetches initial state via REST on mount', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockResolvedValue({ data: makeState('guild-1', 60) })

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        await waitFor(() => {
            expect(result.current.state.volume).toBe(60)
        })
    })

    test('records a failed initial load instead of leaving the skeleton stuck forever', async () => {
        // SSE never opens (API down / 403) and the REST fallback also
        // rejects: previously lastStateUpdate stayed null forever, so the
        // hero and queue skeletons never resolved and nothing told the user
        // why.
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockRejectedValue(new Error('network down'))

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        expect(result.current.lastStateUpdate).toBeNull()

        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )
        expect(result.current.error).toEqual(expect.any(String))
        expect(result.current.error).not.toBeNull()
        expect(result.current.isConnected).toBe(false)
    })

    test('clears the initial-load-failure error once SSE recovers with a heartbeat', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockRejectedValue(new Error('network down'))

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        await waitFor(() => expect(result.current.error).not.toBeNull())

        act(() => {
            listeners.onopen?.()
            listeners.onmessage?.({
                data: JSON.stringify({ type: 'heartbeat' }),
            })
        })

        await waitFor(() => expect(result.current.error).toBeNull())
    })

    test('clears the initial-load-failure error once SSE delivers real state', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockRejectedValue(new Error('network down'))

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        await waitFor(() => expect(result.current.error).not.toBeNull())

        act(() => {
            listeners.onopen?.()
            listeners.onmessage?.({
                data: JSON.stringify(makeState('guild-1', 42)),
            })
        })

        await waitFor(() => expect(result.current.error).toBeNull())
        expect(result.current.state.volume).toBe(42)
    })

    test('does not clear an unrelated command-failure error on a later heartbeat', async () => {
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockResolvedValue({ data: makeState('guild-1') })

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )

        const action = createDeferred<unknown>()
        act(() => {
            void sendCommand(() => action.promise, undefined, 'volume')
        })
        await act(async () => {
            action.reject(new Error('command failed'))
            await Promise.resolve()
        })
        await waitFor(() => expect(result.current.error).not.toBeNull())

        act(() => {
            listeners.onmessage?.({
                data: JSON.stringify({ type: 'heartbeat' }),
            })
        })

        // A heartbeat after a genuine command failure must not silently
        // erase that error — only the initial-load-failure message is
        // scoped to auto-clear.
        expect(result.current.error).not.toBeNull()
    })

    test('does not let a command error taken right after a failed initial load get wiped by the next heartbeat', async () => {
        // Initial REST load fails (sets error + initialLoadFailedRef), then
        // before any SSE signal arrives a command also fails and overwrites
        // `error` with its own message. sendCommand never touched the ref,
        // so the next heartbeat would otherwise still treat that newer,
        // unrelated error as the stale load-failure message and clear it.
        const { sse, listeners } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockRejectedValue(new Error('network down'))

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        await waitFor(() => expect(result.current.error).not.toBeNull())

        const action = createDeferred<unknown>()
        act(() => {
            void sendCommand(() => action.promise, undefined, 'volume')
        })
        await act(async () => {
            action.reject(new Error('command failed'))
            await Promise.resolve()
        })
        await waitFor(() =>
            expect(result.current.error).toContain('command failed'),
        )

        act(() => {
            listeners.onmessage?.({
                data: JSON.stringify({ type: 'heartbeat' }),
            })
        })

        expect(result.current.error).toContain('command failed')
    })

    test('resets lastStateUpdate to null when switching guilds', async () => {
        const firstSSE = makeMockSSE()
        const secondSSE = makeMockSSE()
        mockCreateSSEConnection
            .mockReturnValueOnce(firstSSE.sse)
            .mockReturnValueOnce(secondSSE.sse)

        const secondGuildState = createDeferred<{ data: QueueState }>()
        mockGetState
            .mockResolvedValueOnce({ data: makeState('guild-1') })
            .mockReturnValueOnce(secondGuildState.promise)

        const { result, rerender } = renderHook(
            ({ guildId }) => useMusicPlayer(guildId),
            { initialProps: { guildId: 'guild-1' } },
        )

        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )

        rerender({ guildId: 'guild-2' })

        // Guild 2's own getState/SSE payload has not resolved yet — without
        // the reset, this would still hold guild 1's stale timestamp and the
        // UI would render the freshly-cleared EMPTY_STATE as "loaded"
        // instead of showing a loading skeleton.
        expect(result.current.lastStateUpdate).toBeNull()

        secondGuildState.resolve({ data: makeState('guild-2', 40) })
        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )
    })

    test('does not let an old guild rollback update a new visit to that guild', async () => {
        const firstSSE = makeMockSSE()
        const secondSSE = makeMockSSE()
        const thirdSSE = makeMockSSE()
        mockCreateSSEConnection
            .mockReturnValueOnce(firstSSE.sse)
            .mockReturnValueOnce(secondSSE.sse)
            .mockReturnValueOnce(thirdSSE.sse)

        const rollback = createDeferred<{ data: QueueState }>()
        mockGetState
            .mockResolvedValueOnce({ data: makeState('guild-1') })
            .mockReturnValueOnce(rollback.promise)
            .mockResolvedValueOnce({ data: makeState('guild-2', 25) })
            .mockResolvedValueOnce({ data: makeState('guild-1', 35) })

        const { result, rerender } = renderHook(
            ({ guildId }) => useMusicPlayer(guildId),
            { initialProps: { guildId: 'guild-1' } },
        )
        const action = createDeferred<unknown>()
        let command: Promise<boolean | undefined> | undefined

        act(() => {
            command = sendCommand(
                () => action.promise,
                { volume: 75 },
                'volume',
            )
        })
        act(() => action.reject(new Error('command failed')))

        await waitFor(() => expect(mockGetState).toHaveBeenCalledTimes(2))

        rerender({ guildId: 'guild-2' })
        await waitFor(() =>
            expect(result.current.state.guildId).toBe('guild-2'),
        )
        rerender({ guildId: 'guild-1' })
        await waitFor(() => expect(result.current.state.volume).toBe(35))

        rollback.resolve({ data: makeState('guild-1', 99) })
        await act(async () => {
            await command
        })

        expect(result.current.state.guildId).toBe('guild-1')
        expect(result.current.state.volume).toBe(35)
        expect(result.current.error).toBeNull()
    })

    test('does not let a finishing command clear a newer pending action', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        const firstAction = createDeferred<unknown>()
        const secondAction = createDeferred<unknown>()
        let firstCommand: Promise<boolean | undefined> | undefined
        let secondCommand: Promise<boolean | undefined> | undefined

        act(() => {
            firstCommand = sendCommand(
                () => firstAction.promise,
                undefined,
                'pause',
            )
        })
        act(() => {
            secondCommand = sendCommand(
                () => secondAction.promise,
                undefined,
                'skip',
            )
        })

        expect(result.current.pendingAction).toBe('skip')
        expect(result.current.isLoading).toBe(true)

        firstAction.resolve(undefined)
        await act(async () => {
            await firstCommand
        })

        expect(result.current.pendingAction).toBe('skip')
        expect(result.current.isLoading).toBe(true)

        secondAction.resolve(undefined)
        await act(async () => {
            await secondCommand
        })

        expect(result.current.pendingAction).toBeNull()
        expect(result.current.isLoading).toBe(false)
    })

    test('keeps the older action pending when the newer action finishes first', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        const firstAction = createDeferred<unknown>()
        const secondAction = createDeferred<unknown>()
        let firstCommand: Promise<boolean | undefined> | undefined
        let secondCommand: Promise<boolean | undefined> | undefined

        act(() => {
            firstCommand = sendCommand(
                () => firstAction.promise,
                undefined,
                'pause',
            )
        })
        act(() => {
            secondCommand = sendCommand(
                () => secondAction.promise,
                undefined,
                'skip',
            )
        })

        expect(result.current.pendingAction).toBe('skip')
        expect(result.current.isLoading).toBe(true)

        secondAction.resolve(undefined)
        await act(async () => {
            await secondCommand
        })

        expect(result.current.pendingAction).toBe('pause')
        expect(result.current.isLoading).toBe(true)

        firstAction.resolve(undefined)
        await act(async () => {
            await firstCommand
        })

        expect(result.current.pendingAction).toBeNull()
        expect(result.current.isLoading).toBe(false)
    })

    test('surfaces a rollback queue refresh failure', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState
            .mockResolvedValueOnce({ data: makeState('guild-1') })
            .mockRejectedValueOnce(new Error('refresh unavailable'))

        const { result } = renderHook(() => useMusicPlayer('guild-1'))

        await act(async () => {
            await sendCommand(
                () => Promise.reject(new Error('command failed')),
                { volume: 75 },
                'volume',
            )
        })

        expect(result.current.error).toBe(
            'volume: command failed. Queue refresh failed: refresh unavailable',
        )
    })

    test('treats a success: false answer as a failed command', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockResolvedValue({ data: makeState('guild-1') })

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )

        let refused: boolean | undefined
        let accepted: boolean | undefined
        await act(async () => {
            refused = await sendCommand(async () => ({
                data: { success: false, error: 'Join a voice channel' },
            }))
        })
        expect(refused).toBe(false)
        expect(result.current.error).toContain('Join a voice channel')

        await act(async () => {
            accepted = await sendCommand(async () => ({
                data: { success: true },
            }))
        })
        expect(accepted).toBe(true)
    })

    test('says a DJ role blocked the command in plain words', async () => {
        const { sse } = makeMockSSE()
        mockCreateSSEConnection.mockReturnValue(sse)
        mockGetState.mockResolvedValue({ data: makeState('guild-1') })

        const { result } = renderHook(() => useMusicPlayer('guild-1'))
        await waitFor(() =>
            expect(result.current.lastStateUpdate).toEqual(expect.any(Number)),
        )

        await act(async () => {
            await sendCommand(async () => ({
                data: { success: false, error: 'dj_only' },
            }))
        })
        expect(result.current.error).toBe(
            'Only the DJ role and server managers can control the music in this server.',
        )
    })
})
