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
    /**
     * false for a standby bot (deploy handover): these listen to the bot
     * user's own voice state on the client, so in a standby they would see
     * the old bot leave and wipe the snapshots about to be restored. The
     * standby registers them when it takes over (setupClientVoiceHandlers).
     */
    clientVoiceHandlers?: boolean
}

const voiceHandlerClients = new WeakSet<CustomClient>()

/**
 * Handlers on the client that react to the bot's own voice state. Once per
 * client: a deploy standby registers them at its first received guild, and
 * its full activation calls this again.
 */
export function setupClientVoiceHandlers(client: CustomClient): void {
    if (voiceHandlerClients.has(client)) return
    voiceHandlerClients.add(client)
    setupVoiceKickDetection(client)
    setupStageSpeaker(client)
    setupVoiceAudibilityCheck(client)
}

export const createPlayerWithHandlers = ({
    client,
    clientVoiceHandlers = true,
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
    if (clientVoiceHandlers) setupClientVoiceHandlers(client)

    return player
}
