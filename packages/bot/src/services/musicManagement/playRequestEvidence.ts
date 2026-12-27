import { countCohortWrite } from '../../utils/monitoring/cohortWrites'
import { randomUUID } from 'node:crypto'
import type { SearchResult, Track } from 'discord-player'
import { getPrismaClient, warnLog } from '@lucky/shared/utils'

type Source =
    | 'play'
    | 'search'
    | 'artist'
    | 'album'
    | 'web_play'
    | 'web_import'
    | 'playskip'
    | 'playtop'
    | 'play_mode'
    | 'server_playlist'
export type PendingRequest = {
    key: string
    source: Source
    requestedAt: number
}
type Binding = { guildId: string; request: PendingRequest; consumed: boolean }

// Keep attribution out of extractor metadata, cache entries and public replies.
const bindings = new WeakMap<object, Binding>()

// The admission and first start can race, including across a Guild handover.
// PostgreSQL LEAST ignores nulls. No read before write or wait on playback.
async function record(
    { guildId, request }: Binding,
    start: Date | null,
): Promise<void> {
    const stage = start ? 'start' : 'request'
    try {
        const rows = await getPrismaClient().$executeRaw`
            INSERT INTO play_requests ("requestKey", "guildId", source, "requestedAt", "firstStartedAt")
            VALUES (${request.key}::uuid, ${guildId}, ${request.source}, ${new Date(request.requestedAt)}, ${start})
            ON CONFLICT ("requestKey") DO UPDATE
            SET "firstStartedAt" = LEAST(play_requests."firstStartedAt", EXCLUDED."firstStartedAt")
            WHERE play_requests."guildId" = EXCLUDED."guildId"
              AND play_requests."requestedAt" = EXCLUDED."requestedAt"
              AND play_requests.source = EXCLUDED.source
              AND EXCLUDED."firstStartedAt" IS NOT NULL
              AND (play_requests."firstStartedAt" IS NULL OR EXCLUDED."firstStartedAt" < play_requests."firstStartedAt")
        `
        countCohortWrite(stage, rows === 0 ? 'unchanged' : 'written')
    } catch {
        countCohortWrite(stage, 'failed')
        warnLog?.({
            message: 'Music request evidence write failed',
            data: {
                stage,
                source: request.source,
            },
        })
    }
}

export function beginRequest(
    owner: object,
    guildId: string,
    source: Source,
    requestedAt = Date.now(),
): void {
    const binding = {
        guildId,
        request: { key: randomUUID(), source, requestedAt },
        consumed: false,
    }
    bindings.set(owner, binding)
    void record(binding, null)
}

export function bindTracks(owner: object, tracks: readonly Track[]): void {
    const binding = bindings.get(owner)
    if (!binding || binding.consumed) return
    for (const track of tracks) bindings.set(track, binding)
}

export function bindResult(owner: object, result: SearchResult): SearchResult {
    bindTracks(owner, result.playlist?.tracks ?? result.tracks.slice(0, 1))
    return result
}

function isAutomatic(track: Track): boolean {
    return Boolean(
        (track.metadata as { isAutoplay?: boolean } | null)?.isAutoplay,
    )
}

export function pendingRequest(track: Track): PendingRequest | undefined {
    const binding = bindings.get(track)
    return binding && !binding.consumed && !isAutomatic(track)
        ? binding.request
        : undefined
}

export function copyRequest(from: Track, to: Track): void {
    if (pendingRequest(from)) bindTracks(from, [to])
}

export function restoreRequest(
    guildId: string,
    track: Track,
    request?: PendingRequest,
): void {
    if (request && !isAutomatic(track))
        bindings.set(track, { guildId, request, consumed: false })
}

export async function observeStart(
    guildId: string,
    track: Track,
    resumed: boolean,
    now = Date.now(),
): Promise<void> {
    const binding = bindings.get(track)
    if (!binding || binding.guildId !== guildId || binding.consumed) return
    bindings.delete(track)
    if (resumed || isAutomatic(track) || now < binding.request.requestedAt)
        return
    binding.consumed = true
    await record(binding, new Date(now))
}
