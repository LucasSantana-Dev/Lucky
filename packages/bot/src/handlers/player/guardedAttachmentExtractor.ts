import type { ChildProcess } from 'node:child_process'
import type { IncomingMessage, RequestOptions } from 'node:http'
import { finished, PassThrough, type Readable } from 'node:stream'
import { AttachmentExtractor } from '@discord-player/extractor'
import { QueryType, Util } from 'discord-player'
import type {
    ExtractorInfo,
    ExtractorSearchContext,
    SearchQueryType,
    Track,
} from 'discord-player'
import { escapeMarkdown } from 'discord.js'
import { warnLog } from '@lucky/shared/utils'
import { safeUrlOrigin } from '../../utils/monitoring/sentry'
import { isHost } from '../../utils/general/urlHost'
import { hasIndexAtEnd } from './mp4Layout'
import {
    getFromPublicHost,
    isPublicAddress,
    publicRequestOptions,
    type AddressPolicy,
} from './publicAddress'

const CONNECT_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3
const REDIRECT_STATUSES = [301, 302, 303, 307, 308]

// The host of a link sees the address of the server the bot runs on, so only
// hosts whose uploaders cannot read access logs belong here. Their subdomains
// are included.
export const DIRECT_LINK_HOSTS: readonly string[] = [
    'cdn.discordapp.com',
    'media.discordapp.net',
    'archive.org',
    'raw.githubusercontent.com',
]

type GuardOptions = {
    /** Tests reach a local server through this. Production passes nothing. */
    isAddressAllowed?: AddressPolicy
    allowedHosts?: readonly string[]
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
 * A GET that follows redirects, checking each hop before connecting to it.
 * The caller's headers stay with the origin of its link.
 */
async function getFromAllowedHost(
    link: string,
    { allowedHosts, isAddressAllowed }: Required<GuardOptions>,
    signal: AbortSignal,
    headers?: RequestOptions['headers'],
) {
    let url = new URL(link)
    const { origin } = url
    for (let redirects = 0; ; redirects++) {
        if (!isHost(url.href, ...allowedHosts)) {
            throw new Error('Host is not a known file host')
        }
        const sent = url.origin === origin ? headers : undefined
        const response = await getFromPublicHost(
            url.href,
            isAddressAllowed,
            signal,
            sent,
        )
        const { location } = response.headers
        const status = response.statusCode ?? 0
        if (!location || !REDIRECT_STATUSES.includes(status)) {
            return { response, href: url.href, headers: sent }
        }
        response.destroy()
        if (redirects === MAX_REDIRECTS) throw new Error('Too many redirects')
        url = new URL(location, url)
    }
}

/** The last part of a link: the parent's title for a file without tags. */
function fileName(url: string): string | undefined {
    return url.split('/').filter(Boolean).pop()?.split('?')[0].trim()
}

/** A percent-encoded name as a person reads it, or as it is if malformed. */
function readableName(name: string): string {
    try {
        return decodeURIComponent(name)
    } catch {
        return name
    }
}

/**
 * discord-player's AttachmentExtractor, limited to known file hosts on
 * public addresses. The bot does the download itself and hands over the bytes:
 * given a URL, FFmpeg would resolve the name and follow redirects on its own.
 * It keeps the parent's identifier, which the play command matches on.
 */
export class GuardedAttachmentExtractor extends AttachmentExtractor {
    private get guard(): Required<GuardOptions> {
        const options = this.options as GuardOptions
        return {
            isAddressAllowed: options.isAddressAllowed ?? isPublicAddress,
            allowedHosts: options.allowedHosts ?? DIRECT_LINK_HOSTS,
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
        const guard = this.guard
        const request = new AbortController()
        const timer = setTimeout(() => request.abort(), guard.timeoutMs)
        try {
            const callerOptions = context.requestOptions as
                RequestOptions | undefined
            // The link as sent, cleaned: it goes into embeds and searches.
            const link = new URL(query)
            // The parent follows no redirects, so it gets where they lead.
            const file = await getFromAllowedHost(
                link.href,
                guard,
                request.signal,
                callerOptions?.headers,
            )
            // Read now, while the answer is fresh. Leaving the loop early
            // destroys the response.
            const indexAtEnd = await hasIndexAtEnd(file.response)
            const result = await super.handle(file.href, {
                ...context,
                requestOptions: publicRequestOptions(
                    guard.isAddressAllowed,
                    request.signal,
                    file.headers,
                ),
            })
            // A request that fails here refuses the link too: an error the
            // user can act on beats a song that may play as silence.
            if (result.tracks.length > 0 && indexAtEnd) {
                throw new Error('MP4 index is at the end of the file')
            }
            for (const track of result.tracks) {
                // The parent stores the options it was given on the track.
                const raw = track.raw as { requestOptions?: unknown }
                if (callerOptions) raw.requestOptions = callerOptions
                else delete raw.requestOptions
                // The parent names an untagged file and its author after
                // where the link led. The track constructor escapes titles.
                const named = fileName(file.href) ?? ''
                if (track.title === escapeMarkdown(named)) {
                    const sent = fileName(query) ?? named
                    track.title = escapeMarkdown(readableName(sent))
                    track.cleanTitle = Util.cleanTitle(track.title, 'arbitrary')
                }
                if (track.author === new URL(file.href).hostname) {
                    track.author = link.hostname
                }
                track.description = `${track.title} by ${track.author}`
                // Not where the link led: that can change before playing.
                track.url = link.href
                Object.assign(track.raw, { engine: link.href })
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

        const guard = this.guard
        // Only until the headers arrive: a long or paused song is not a fault.
        const connect = new AbortController()
        const timer = setTimeout(() => connect.abort(), guard.timeoutMs)
        let response: IncomingMessage
        try {
            ;({ response } = await getFromAllowedHost(
                engine,
                guard,
                connect.signal,
                requestOptions?.headers,
            ))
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
