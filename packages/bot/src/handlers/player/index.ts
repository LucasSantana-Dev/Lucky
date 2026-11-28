import type { Player } from 'discord-player'
import type { CustomClient } from '../../types'
import { createPlayer } from './playerFactory'
import { scopeQueueEventLogs } from './queueLogContext'
import { setupErrorHandlers } from './errorEventHandlers'
import {
    setupLifecycleHandlers,
    setupStageSpeaker,
    setupVoiceKickDetection,
} from './lifecycleHandlers'
import { setupTrackHandlers } from './trackEventHandlers'
import { setupVoiceAudibilityCheck } from './voiceAudibility'

type CreatePlayerParams = {
    client: CustomClient
}

export const createPlayerWithHandlers = ({
    client,
}: CreatePlayerParams): Player => {
    const player = createPlayer({ client })

    player.events.removeAllListeners()

    const handlerTarget = player as unknown as {
        events: { on: (event: string, handler: Function) => void }
    }
    // Every queue event handler, here and registered later, logs inside its
    // own queue's guild context.
    scopeQueueEventLogs(handlerTarget)
    setupErrorHandlers(handlerTarget)
    setupLifecycleHandlers(handlerTarget)
    setupTrackHandlers({ player: handlerTarget, client })
    setupVoiceKickDetection(client)
    setupStageSpeaker(client)
    setupVoiceAudibilityCheck(client)

    return player
}
