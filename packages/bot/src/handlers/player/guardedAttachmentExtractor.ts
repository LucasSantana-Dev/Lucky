import type { ChildProcess } from 'node:child_process'
import type { IncomingMessage, RequestOptions } from 'node:http'
import { finished, PassThrough, type Readable } from 'node:stream'
import { AttachmentExtractor } from '@discord-player/extractor'
import { QueryType } from 'discord-player'
import type {
    ExtractorInfo,
    ExtractorSearchContext,
    SearchQueryType,
    Track,
} from 'discord-player'
import { warnLog } from '@lucky/shared/utils'
import { safeUrlOrigin } from '../../utils/monitoring/sentry'
import { hasIndexAtEnd } from './mp4Layout'
import {
    assertPublicUrl,
    getFromPublicHost,
    isPublicAddress,
    publicRequestOptions,
    type AddressPolicy,
} from './publicAddress'

const CONNECT_TIMEOUT_MS = 10_000

type GuardOptions = {
    /** Tests reach a local server through this. Production passes nothing. */
    isAddressAllowed?: AddressPolicy
    timeoutMs?: number
}

/**
 * The response as a stream that ends when the connection does. A stream error
 * would make discord-player destroy its FFmpeg stream, which then never ends,
 * and the player would wait on a dead track.
 */
function endingBody(response: IncomingMessage): PassThrough {
    const body = new PassThrough()
    finished(response, (error) => {
        if (error && !body.destroyed) {
            warnLog({ message: 'Attachments: stream dropped', error })
        }
        body.end()
    })
    response.pipe(body)
    body.once('close', () => response.destroy())
    return body
}

/**
 * `pipe` does not destroy its source when the destination goes away, so the
 * connection would stay open after a skip. discord-player's FFmpeg stream
 * never emits `close`: its child process exiting is the signal there.
 */
function destroyWithDestination(body: PassThrough): void {
    const pipe = body.pipe.bind(body)
    body.pipe = (destination, options) => {
        const release = () => body.destroy()
        destination.once('close', release)
        const { process: child } = destination as { process?: ChildProcess }
        child?.once('exit', release)
        return pipe(destination, options)
    }
}

function logRefused(url: string, error: unknown): void {
    warnLog({
        message: 'Attachments: link not fetched',
        data: {
            url: safeUrlOrigin(url),
            code: (error as { code?: string }).code,
            error: (error as Error).message,
        },
    })
}

/**
 * discord-player's AttachmentExtractor, limited to public hosts. The bot does
 * the download itself and hands over the bytes: given a URL, FFmpeg would
 * resolve the name and follow redirects on its own. It keeps the parent's
 * identifier, which the play command matches on.
 */
export class GuardedAttachmentExtractor extends AttachmentExtractor {
    private get guard(): Required<GuardOptions> {
        const options = this.options as GuardOptions
        return {
            isAddressAllowed: options.isAddressAllowed ?? isPublicAddress,
            timeoutMs: options.timeoutMs ?? CONNECT_TIMEOUT_MS,
        }
    }

    // The parent also claims local file paths, which the bot never asks for.
    override async validate(
        query: string,
        type?: SearchQueryType | null,
    ): Promise<boolean> {
        return type === QueryType.ARBITRARY && super.validate(query, type)
    }

    override async handle(
        query: string,
        context: ExtractorSearchContext,
    ): Promise<ExtractorInfo> {
        const { isAddressAllowed, timeoutMs } = this.guard
        const request = new AbortController()
        const timer = setTimeout(() => request.abort(), timeoutMs)
        try {
            assertPublicUrl(query, isAddressAllowed)
            const callerOptions = context.requestOptions as
                RequestOptions | undefined
            const result = await super.handle(query, {
                ...context,
                requestOptions: publicRequestOptions(
                    isAddressAllowed,
                    request.signal,
                    callerOptions?.headers,
                ),
            })
            // A request that fails here refuses the link too: an error the
            // user can act on beats a song that may play as silence.
            if (result.tracks.length > 0) {
                const file = await getFromPublicHost(
                    query,
                    isAddressAllowed,
                    request.signal,
                    callerOptions?.headers,
                )
                // Leaving the loop early destroys the response.
                if (await hasIndexAtEnd(file)) {
                    throw new Error('MP4 index is at the end of the file')
                }
            }
            for (const track of result.tracks) {
                // The parent stores the options it was given on the track.
                const raw = track.raw as { requestOptions?: unknown }
                if (callerOptions) raw.requestOptions = callerOptions
                else delete raw.requestOptions
            }
            return result
        } catch (error) {
            logRefused(query, error)
            return this.createResponse()
        } finally {
            clearTimeout(timer)
            // Releases the connection the parent leaves open after probing.
            request.abort()
        }
    }

    // discord-player plays a Readable; the parent's type does not list it.
    override async stream(
        track: Track,
    ): ReturnType<AttachmentExtractor['stream']> {
        const { engine, requestOptions } = track.raw as {
            engine?: string
            requestOptions?: RequestOptions
        }
        if (!engine) throw new Error('Could not find stream source')

        const { isAddressAllowed, timeoutMs } = this.guard
        // Only until the headers arrive: a long or paused song is not a fault.
        const connect = new AbortController()
        const timer = setTimeout(() => connect.abort(), timeoutMs)
        let response: IncomingMessage
        try {
            response = await getFromPublicHost(
                engine,
                isAddressAllowed,
                connect.signal,
                requestOptions?.headers,
            )
        } catch (error) {
            logRefused(engine, error)
            throw error
        } finally {
            clearTimeout(timer)
        }

        const status = response.statusCode ?? 0
        if (status < 200 || status >= 300) {
            response.destroy()
            throw new Error(`Attachment stream refused: HTTP ${status}`)
        }
        const body = endingBody(response)
        destroyWithDestination(body)
        return body satisfies Readable as unknown as string
    }
}
