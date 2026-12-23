import { QueryResolver } from 'discord-player'
import { debugLog, warnLog } from '@lucky/shared/utils'
import { withTimeout } from '@lucky/shared/utils/async'

type ShortLinkRule = {
    /** Service name used in logs, e.g. "SoundCloud". */
    label: string
    /** Exact hosts of the service's short links. */
    shortHosts: readonly string[]
    /** True for a host the expanded link may land on. */
    isTargetHost: (host: string) => boolean
    /**
     * HEAD skips the body. GET is for a service whose short link may answer
     * a non-browser with a page that links the target instead of redirecting,
     * so the link is read from the page.
     */
    method: 'HEAD' | 'GET'
}

const SOUNDCLOUD_SHORT_LINK: ShortLinkRule = {
    label: 'SoundCloud',
    shortHosts: ['on.soundcloud.com'],
    isTargetHost: (host) =>
        host === 'soundcloud.com' || host.endsWith('.soundcloud.com'),
    method: 'HEAD',
}

// Links from the Spotify mobile share sheet (#3274).
const SPOTIFY_SHORT_LINK: ShortLinkRule = {
    label: 'Spotify',
    shortHosts: ['spotify.link', 'spotify.app.link'],
    isTargetHost: (host) => host === 'open.spotify.com',
    method: 'GET',
}

/** Host of an http(s) URL; null for anything else (file:, data:, junk). */
function hostOf(url: string): string | null {
    try {
        const parsed = new URL(url)
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return null
        }
        return parsed.hostname.toLowerCase().replace(/\.$/, '')
    } catch {
        return null
    }
}

function findTargetInPage(page: string, rule: ShortLinkRule): string | null {
    for (const match of page.matchAll(/https:\/\/[^\s"'<>]+/g)) {
        const candidate = match[0].replaceAll('&amp;', '&')
        const host = hostOf(candidate)
        if (host && rule.isTargetHost(host)) return candidate
    }
    return null
}

const MAX_SHORT_LINK_HOPS = 5

/**
 * Follows the short link one redirect at a time and checks every `Location`
 * before requesting it: only the rule's short hosts are ever fetched, and the
 * first target-host URL is returned without fetching it. Following redirects
 * blindly would let a crafted short link make the bot request any URL,
 * including internal ones.
 */
async function resolveShortLink(
    url: string,
    rule: ShortLinkRule,
): Promise<string> {
    let current = url
    for (let hop = 0; hop < MAX_SHORT_LINK_HOPS; hop++) {
        const response = await (global.fetch as typeof fetch)(current, {
            method: rule.method,
            redirect: 'manual',
        })
        const location = response.headers?.get('location')
        if (response.status >= 300 && response.status < 400 && location) {
            const next = new URL(location, current).toString()
            const nextHost = hostOf(next)
            // Short hosts first: on.soundcloud.com is also a soundcloud.com
            // subdomain, and a hop between short links is not the target.
            if (nextHost && rule.shortHosts.includes(nextHost)) {
                current = next
                continue
            }
            if (nextHost && rule.isTargetHost(nextHost)) return next
            throw new Error(
                `Redirect destination is not a ${rule.label} URL: ${next}`,
            )
        }

        const fromPage =
            rule.method === 'GET'
                ? findTargetInPage(await response.text(), rule)
                : null
        if (fromPage) return fromPage
        throw new Error(
            `${rule.label} short link did not redirect (status ${response.status})`,
        )
    }
    throw new Error(`${rule.label} short link redirected too many times`)
}

/**
 * Expands a short link by following its redirect, with a 5-second timeout.
 * Returns the original URL when it is not one of the rule's short links or
 * when expansion fails.
 *
 * Security: only the rule's exact short hosts are requested, redirects are
 * checked hop by hop, and the result must land on one of its target hosts.
 */
async function expandShortLink(
    url: string,
    rule: ShortLinkRule,
): Promise<string> {
    const host = hostOf(url)
    if (!host || !rule.shortHosts.includes(host)) return url

    try {
        const expanded = await withTimeout(
            resolveShortLink(url, rule),
            5000,
            `${rule.label.toLowerCase()}-short-url-expansion`,
        )
        debugLog({
            message: `${rule.label} short URL expanded`,
            data: { originalUrl: url, expandedUrl: expanded },
        })
        return expanded
    } catch (error) {
        // Network error, timeout, or security validation failed: gracefully
        // fall back. warn, not debug: debug is filtered out in production, so
        // the user saw a generic "No results found" from the resolver with no
        // record that expansion was the step that actually failed (#1994).
        warnLog({
            message: `${rule.label} short URL expansion failed, using original URL`,
            data: { originalUrl: url, error: String(error) },
        })
        return url
    }
}

/** Expands on.soundcloud.com short links to the soundcloud.com URL. */
export function expandSoundCloudShortUrl(url: string): Promise<string> {
    return expandShortLink(url, SOUNDCLOUD_SHORT_LINK)
}

/** Expands spotify.link and spotify.app.link to the open.spotify.com URL. */
export function expandSpotifyShortUrl(url: string): Promise<string> {
    return expandShortLink(url, SPOTIFY_SHORT_LINK)
}

/**
 * player.search expands short links itself, following each redirect to any
 * address. This replaces that step with the checked expansions above, for
 * every search route.
 */
export function useSafeShortLinks(): void {
    QueryResolver.preResolve = async (query) =>
        expandSpotifyShortUrl(await expandSoundCloudShortUrl(query))
}
