import { createHmac, timingSafeEqual } from 'node:crypto'

/** How long a Spotify / Last.fm link `state` stays valid after it is issued. */
export const LINK_STATE_TTL_SEC = 15 * 60

/** Clock difference tolerated between the bot that signs and the backend that verifies. */
const CLOCK_SKEW_SEC = 60

function sign(discordId: string, expiresAt: number, secret: string): string {
    return createHmac('sha256', secret)
        .update(`${discordId}.${expiresAt}`, 'utf8')
        .digest('hex')
}

/**
 * Signed `state` for the account-link flows: `<discordId b64url>.<exp>.<hmac>`.
 * The expiry is inside the signature, so a state that leaks (a log line, a
 * shared link) stops working after LINK_STATE_TTL_SEC instead of binding a
 * third-party account to that Discord user forever.
 */
export function signLinkState(
    discordId: string,
    secret: string,
    nowSec: number = Math.floor(Date.now() / 1000),
): string {
    const expiresAt = nowSec + LINK_STATE_TTL_SEC
    const payload = Buffer.from(discordId, 'utf8').toString('base64url')
    return `${payload}.${expiresAt}.${sign(discordId, expiresAt, secret)}`
}

/**
 * Returns the Discord id when the state is authentic and unexpired, else null.
 * Takes the raw query value: anything that is not a string (missing, repeated
 * `?state=` arrays, objects) is simply not a valid state.
 */
export function verifyLinkState(
    state: unknown,
    secret: string,
    nowSec: number = Math.floor(Date.now() / 1000),
): string | null {
    if (typeof state !== 'string') return null
    const parts = state.split('.')
    if (parts.length !== 3) return null
    const [payloadB64, expRaw, sig] = parts
    if (!/^\d{1,12}$/.test(expRaw)) return null
    const expiresAt = Number(expRaw)
    if (
        expiresAt <= nowSec ||
        expiresAt > nowSec + LINK_STATE_TTL_SEC + CLOCK_SKEW_SEC
    ) {
        return null
    }
    const discordId = Buffer.from(payloadB64, 'base64url').toString('utf8')
    if (!/^\d{17,20}$/.test(discordId)) return null
    const expected = Buffer.from(sign(discordId, expiresAt, secret), 'utf8')
    const given = Buffer.from(sig, 'utf8')
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return null
    }
    return discordId
}
