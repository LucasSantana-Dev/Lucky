const createPlayerMock = jest.fn()
const setupVoiceKickDetectionMock = jest.fn()
const setupStageSpeakerMock = jest.fn()
const setupVoiceAudibilityCheckMock = jest.fn()
const setupLifecycleHandlersMock = jest.fn()

jest.mock('./playerFactory', () => ({
    createPlayer: (...args: unknown[]) => createPlayerMock(...args),
}))
jest.mock('./queueLogContext', () => ({ scopeQueueEventLogs: jest.fn() }))
jest.mock('./errorEventHandlers', () => ({ setupErrorHandlers: jest.fn() }))
jest.mock('./lifecycleHandlers', () => ({
    setupLifecycleHandlers: (...args: unknown[]) =>
        setupLifecycleHandlersMock(...args),
    setupStageSpeaker: (...args: unknown[]) => setupStageSpeakerMock(...args),
    setupVoiceKickDetection: (...args: unknown[]) =>
        setupVoiceKickDetectionMock(...args),
}))
jest.mock('./trackEventHandlers', () => ({ setupTrackHandlers: jest.fn() }))
jest.mock('./voiceAudibility', () => ({
    setupVoiceAudibilityCheck: (...args: unknown[]) =>
        setupVoiceAudibilityCheckMock(...args),
}))

import type { CustomClient } from '../../types'
import { createPlayerWithHandlers, setupClientVoiceHandlers } from './index'

const client = { user: { id: 'bot' } } as unknown as CustomClient

describe('createPlayerWithHandlers', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        createPlayerMock.mockReturnValue({
            events: { removeAllListeners: jest.fn(), on: jest.fn() },
        })
    })

    it('registers the voice handlers on the client by default', () => {
        createPlayerWithHandlers({ client })

        expect(setupLifecycleHandlersMock).toHaveBeenCalledTimes(1)
        expect(setupVoiceKickDetectionMock).toHaveBeenCalledWith(client)
        expect(setupStageSpeakerMock).toHaveBeenCalledWith(client)
        expect(setupVoiceAudibilityCheckMock).toHaveBeenCalledWith(client)
    })

    it('leaves the client voice handlers out for a deploy standby', () => {
        const client = { user: { id: 'bot' } } as unknown as CustomClient
        createPlayerWithHandlers({ client, clientVoiceHandlers: false })

        expect(setupLifecycleHandlersMock).toHaveBeenCalledTimes(1)
        expect(setupVoiceKickDetectionMock).not.toHaveBeenCalled()
        expect(setupStageSpeakerMock).not.toHaveBeenCalled()
        expect(setupVoiceAudibilityCheckMock).not.toHaveBeenCalled()

        setupClientVoiceHandlers(client)
        expect(setupVoiceKickDetectionMock).toHaveBeenCalledWith(client)
        expect(setupStageSpeakerMock).toHaveBeenCalledWith(client)
        expect(setupVoiceAudibilityCheckMock).toHaveBeenCalledWith(client)
    })

    it('registers the client voice handlers once per client', () => {
        const client = { user: { id: 'bot' } } as unknown as CustomClient
        setupClientVoiceHandlers(client)
        setupClientVoiceHandlers(client)
        expect(setupVoiceKickDetectionMock).toHaveBeenCalledTimes(1)
        expect(setupStageSpeakerMock).toHaveBeenCalledTimes(1)
        expect(setupVoiceAudibilityCheckMock).toHaveBeenCalledTimes(1)
    })
})
