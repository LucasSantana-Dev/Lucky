import type { Response } from 'express'
import {
    MusicControlService,
    type MusicCommand,
    type MusicCommandData,
    type MusicCommandType,
} from '@lucky/shared/services'

export function param(val: string | string[]): string {
    return typeof val === 'string' ? val : val[0]
}

/**
 * A command for the bot, with the payload its type expects. Commands that
 * carry no payload take no `data` argument.
 */
export function buildCommand<T extends MusicCommandType>(
    guildId: string,
    userId: string,
    type: T,
    ...[data]: [MusicCommandData<T>] extends [never]
        ? []
        : [data: MusicCommandData<T>]
): MusicCommand<T> {
    // TS cannot tie `type` and `data` to one member of a generic union.
    return {
        id: MusicControlService.createCommandId(),
        guildId,
        userId,
        type,
        data,
        timestamp: Date.now(),
    } as MusicCommand<T>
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
