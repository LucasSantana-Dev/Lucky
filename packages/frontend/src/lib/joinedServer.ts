const SNOWFLAKE_RE = /^\d{17,20}$/

export type Join = { guildId: string | null }

/**
 * The public callback URL is editable. Use it for navigation only.
 * A server id cannot confirm installation or grant access.
 */
export function readJoin(search: string): Join | null {
    const params = new URLSearchParams(search)
    if (
        params.has('error') ||
        params.has('error_description') ||
        params.get('message') === 'access_denied' ||
        params.getAll('added').length !== 1 ||
        params.get('added') !== '1' ||
        params.getAll('guild').length > 1
    )
        return null
    const guildId = params.get('guild') ?? ''
    return { guildId: SNOWFLAKE_RE.test(guildId) ? guildId : null }
}
