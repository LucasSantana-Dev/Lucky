/**
 * The Lucky support server.
 *
 * Lives in shared because the URL had already been copied into two places
 * (`Landing.tsx` and `Docs.tsx`), which is exactly how the invite-URL drift
 * started before it reached five divergent copies (#1888, #1894, #1923).
 *
 * The previous value pointed at `discord.gg/lucky`, a community that does
 * not belong to this project, so every visitor who clicked "support" landed
 * in a stranger's server (#2087).
 *
 * The invite is permanent by construction: it was created with
 * "Expire After: Never" and "Max Uses: No limit". A support link on the
 * top.gg listing that silently expires is the failure this constant exists
 * to prevent, so do not replace it with a time-limited invite.
 *
 * The first permanent invite (f2rxBWvqeR) still went invalid by 2026-11-27,
 * so a permanent setting is not a guarantee: when the support link breaks,
 * check this invite first.
 */
export const SUPPORT_SERVER_INVITE_URL = 'https://discord.gg/jAq6Ya4n5e'

/** The Lucky support server (public guild id). Product announcements live in
 * its announcement channel, which other servers can "Follow". */
export const SUPPORT_GUILD_ID = '1541452011466268704'

/**
 * Where "Follow updates" buttons send people: a permanent invite (never
 * expires, no use limit) that lands on the support server's announcements
 * channel, where Discord's own Follow button sits in the header.
 */
export const UPDATES_FOLLOW_URL = 'https://discord.gg/khChwjHqys'
