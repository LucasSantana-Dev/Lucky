import type { Response } from 'express'
import { MusicControlService, type MusicCommand } from '@lucky/shared/services'

export function param(val: string | string[]): string {
    return typeof val === 'string' ? val : val[0]
}

export function buildCommand(
    guildId: string,
    userId: string,
    type: MusicCommand['type'],
    data?: Record<string, unknown>,
): MusicCommand {
    return {
        id: MusicControlService.createCommandId(),
        guildId,
        userId,
        type,
        data,
        timestamp: Date.now(),
    }
}

export const sseClients = new Map<string, Set<Response>>()

/** Open music streams per `${userId}:${guildId}`, for the concurrency cap. */
export const sseStreamCounts = new Map<string, number>()

/**
 * Open music streams per `${userId}:${guildId}`, oldest first. Each entry
 * ends its stream. A stream whose tab went away can stay counted until a
 * write fails (proxies hold the socket), so a new stream over the cap ends
 * the oldest one instead of being refused.
 */
export const sseStreamEvictors = new Map<string, Array<() => void>>()
