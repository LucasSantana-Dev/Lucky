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

    // Every handler below logs inside its own queue's guild context.
    const scoped = scopeQueueEventLogs(
        player as unknown as {
            events: { on: (event: string, handler: Function) => void }
        },
    )
    setupErrorHandlers(scoped)
    setupLifecycleHandlers(scoped)
    setupTrackHandlers({ player: scoped, client })
    setupVoiceKickDetection(client)
    setupStageSpeaker(client)
    setupVoiceAudibilityCheck(client)

    return player
}
