const SNOWFLAKE_RE = /^\d{17,20}$/

export type Join = { guildId: string | null }

/**
 * Set by the add callback (`/?added=1&guild=<id>`) after someone put Lucky in
 * a server; null on a normal visit.
 */
export function readJoin(search: string): Join | null {
    const params = new URLSearchParams(search)
    if (params.get('added') !== '1') return null
    const guildId = params.get('guild') ?? ''
    return { guildId: SNOWFLAKE_RE.test(guildId) ? guildId : null }
}
