import { infoLog } from '@lucky/shared/utils'
import {
    recordActivationEvent,
    type MusicCommand,
    type MusicCommandResult,
} from '@lucky/shared/services'
import type { CustomClient } from '../../types'
import { setStayConnected } from '../../services/musicManagement/stayConnected'
import { disableRecap, enableRecap } from '../../services/recap/recapStore'
import { resolveRecapChannel } from '../../services/recap/recapScheduler'

// Dashboard writes for the server's week page. The bot stays the only writer
// of the recap columns (#2678) and the only one that can touch a live queue,
// so the backend forwards these instead of saving them itself. The backend
// checks who may change them before forwarding.

type Result = MusicCommandResult

function fail(cmd: MusicCommand, error: string): Result {
    return {
        id: cmd.id,
        guildId: cmd.guildId,
        success: false,
        error,
        timestamp: Date.now(),
    }
}

function ok(cmd: MusicCommand, data?: Record<string, unknown>): Result {
    return {
        id: cmd.id,
        guildId: cmd.guildId,
        success: true,
        data,
        timestamp: Date.now(),
    }
}

/** 24/7 on or off, applied to the queue that is playing right now. */
export async function handleStayConnected(
    client: CustomClient,
    cmd: MusicCommand<'stay_connected'>,
): Promise<Result> {
    const enabled = cmd.data?.enabled
    if (typeof enabled !== 'boolean') return fail(cmd, 'invalid_request')
    const outcome = await setStayConnected(client, cmd.guildId, enabled)
    if (!outcome.saved) return fail(cmd, 'save_failed')
    infoLog({
        message: `24/7 mode turned ${enabled ? 'on' : 'off'} from the dashboard`,
        data: {
            guildId: cmd.guildId,
            userId: cmd.userId,
            liveQueue: outcome.liveQueue,
        },
    })
    return ok(cmd, {
        stayConnected: enabled,
        liveQueue: outcome.liveQueue,
        playing: outcome.playing,
    })
}

/**
 * Turns the weekly recap on in a channel, or moves it, with the same channel
 * checks as /recap channel: a channel Lucky cannot post in is refused here
 * instead of being cleared by the scheduler on Sunday.
 */
export async function handleRecapChannel(
    client: CustomClient,
    cmd: MusicCommand<'recap_channel'>,
): Promise<Result> {
    const channelId = cmd.data?.channelId
    if (typeof channelId !== 'string' || channelId.length === 0) {
        return fail(cmd, 'invalid_request')
    }
    const guild = client.guilds.cache.get(cmd.guildId)
    if (!guild) return fail(cmd, 'guild_not_found')
    const target = await resolveRecapChannel(guild, channelId)
    if ('reason' in target) return fail(cmd, target.reason)
    await enableRecap(guild.id, target.channel.id, new Date())
    infoLog({
        message: 'recap: enabled from the dashboard',
        data: {
            guildId: guild.id,
            channelId: target.channel.id,
            userId: cmd.userId,
        },
    })
    return ok(cmd, {
        channelId: target.channel.id,
        canAttach: target.canAttach,
    })
}

/** Turns the weekly recap off, like /recap off. */
export async function handleRecapOff(
    _client: CustomClient,
    cmd: MusicCommand,
): Promise<Result> {
    const wasOn = await disableRecap(cmd.guildId)
    infoLog({
        message: 'recap: disabled from the dashboard',
        data: { guildId: cmd.guildId, userId: cmd.userId, wasOn },
    })
    if (wasOn) {
        void recordActivationEvent(cmd.guildId, 'recap_disabled', 'dashboard')
    }
    return ok(cmd, { wasOn })
}
