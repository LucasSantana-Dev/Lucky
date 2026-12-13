import { TOP_GG_BOT_ID } from './topgg'

/**
 * The invite permission set. Music-only since #2736 (amendment 1 of
 * `decisions/2026-10-18-music-first-business-review-amendments.md`), which
 * narrows `decisions/2026-06-18-invite-permission-scope.md`:
 *
 *   music   View Channels, Send Messages, Embed Links, Connect, Speak
 *   recap   Attach Files: the weekly recap image card (without it the recap
 *           falls back to a text embed)
 *   status  Set Voice Channel Status: the playing track in the voice channel
 *           status (#3005, owner decision 2026-12-13)
 *
 * Manage Messages (auto-mod deletion) and View Audit Log (moderation case
 * attribution) were dropped: no music command needs them, and an invite that
 * asks for them is part of why 28% of new servers removed the bot within 5
 * minutes. Servers that use moderation grant them by hand.
 *
 * **Never Administrator.** The bot genuinely does not need it: `Administrator`
 * appears in this codebase only as `setDefaultMemberPermissions`, which gates
 * *who may invoke a command*, not what the bot itself can do.
 *
 * The high-alarm permissions (Ban/Kick/ManageRoles/ManageChannels/ManageGuild/
 * ModerateMembers) are deliberately **not** in the invite. They are escalated
 * on demand, and commands needing them check `interaction.appPermissions` and
 * prompt rather than throwing a raw `50013` (#1498).
 *
 * This lives in shared because five copies had drifted apart (#1888, #1894,
 * #1923). The docs page shipped `8` (Administrator); so did the dashboard's
 * "add Lucky to this server" flow in `GuildService.generateBotInviteUrl`. The
 * backend redirect shipped `36970496` (Manage Messages, Use External Emojis,
 * Connect, Speak, Use Voice Activity) with no View Channels and no Send
 * Messages, so a bot invited with it could not read or post.
 */
export const BOT_INVITE_PERMISSIONS = '281474979908608'

/** The Discord application id. Public: it appears in every OAuth invite URL. */
export const BOT_CLIENT_ID = TOP_GG_BOT_ID

/**
 * The canonical Discord OAuth invite URL.
 *
 * @param clientId - Override for forks running their own application.
 */
export function buildBotInviteUrl(clientId: string = BOT_CLIENT_ID): string {
    return `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot%20applications.commands&permissions=${BOT_INVITE_PERMISSIONS}`
}

/**
 * Where a guild add came from (#2750). The landing route carries the source
 * through the OAuth `state` parameter so the callback can tie the join to it.
 * The list is deliberately short: anything else collapses to the fallback, so
 * `state` can never be used to write arbitrary text to the table.
 */
export const LANDING_SOURCES = [
    'topgg',
    'discordbotlist',
    'botsgg',
    'meta',
    'landing',
    'github',
    'reddit',
    'bot',
    'recap',
    'dashboard',
] as const

export type LandingSource = (typeof LANDING_SOURCES)[number]

/** Stored when the source is missing or not on the allowlist. */
export const FALLBACK_LANDING_SOURCE = 'unknown'

/**
 * `state` of the add flow starts with this prefix. The dashboard login state
 * is 64 random hex characters, so the two can never be confused.
 */
export const ADD_STATE_PREFIX = 'src.'

const MAX_SOURCE_INPUT_LENGTH = 32

/**
 * `utm_source` values already published on listings, mapped to their allowlist
 * name. The discord.bots.gg listing links `/invite?utm_source=discordbotsgg`.
 */
const SOURCE_ALIASES: Record<string, string> = {
    discordbotsgg: 'botsgg',
}

/** Validate a raw `source` value: allowlist match or the safe fallback. */
export function normalizeLandingSource(raw: unknown): string {
    if (typeof raw !== 'string' || raw.length > MAX_SOURCE_INPUT_LENGTH) {
        return FALLBACK_LANDING_SOURCE
    }
    // Keep letters and digits only: a link pasted from markdown or chat often
    // carries a quote, backtick or period, which would drop the source.
    const trimmed = raw.toLowerCase().replace(/[^a-z0-9]/g, '')
    const value = SOURCE_ALIASES[trimmed] ?? trimmed
    return (LANDING_SOURCES as readonly string[]).includes(value)
        ? value
        : FALLBACK_LANDING_SOURCE
}

/**
 * Separates the click id from the source inside the add state:
 * `src.<source>.<clickId>`. Sources are letters and digits only, so the
 * separator can never be part of one.
 */
const CLICK_ID_SEPARATOR = '.'
const CLICK_ID_RE = /^[A-Za-z0-9_-]{6,32}$/

/** Whether a value is a well-formed invite click id. */
export function isInviteClickId(value: unknown): value is string {
    return typeof value === 'string' && CLICK_ID_RE.test(value)
}

export type AddState = {
    source: string
    /** The `invite_clicks` row this add started from, when it went through /invite. */
    clickId: string | null
}

/**
 * Read the source and click id back out of an OAuth `state`. Returns null
 * when the state is not an add-flow state (e.g. the dashboard login state).
 * A malformed click id is dropped, the source is still read.
 */
export function parseAddStateDetails(state: unknown): AddState | null {
    if (typeof state !== 'string' || !state.startsWith(ADD_STATE_PREFIX)) {
        return null
    }
    const rest = state.slice(ADD_STATE_PREFIX.length)
    const cut = rest.indexOf(CLICK_ID_SEPARATOR)
    const rawSource = cut === -1 ? rest : rest.slice(0, cut)
    const rawClickId = cut === -1 ? null : rest.slice(cut + 1)
    return {
        source: normalizeLandingSource(rawSource),
        clickId: isInviteClickId(rawClickId) ? rawClickId : null,
    }
}

/**
 * Read the source back out of an OAuth `state`. Returns null when the state is
 * not an add-flow state (e.g. the dashboard login state), and the validated
 * source otherwise.
 */
export function parseAddState(state: unknown): string | null {
    return parseAddStateDetails(state)?.source ?? null
}

/**
 * The bot add URL for a landing source: the canonical invite URL (same
 * permissions) plus `response_type=code`, the existing OAuth redirect URI and
 * `state=src.<source>[.<clickId>]`, so Discord returns `guild_id` and `state`
 * to the callback, which links the guild to its source and to the click.
 */
export function buildBotAddUrl(
    source: unknown,
    redirectUri: string,
    clientId: string = BOT_CLIENT_ID,
    clickId?: string,
): string {
    const suffix = isInviteClickId(clickId)
        ? `${CLICK_ID_SEPARATOR}${clickId}`
        : ''
    const state = `${ADD_STATE_PREFIX}${normalizeLandingSource(source)}${suffix}`
    return `${buildBotInviteUrl(clientId)}&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`
}

/**
 * Activation funnel event kinds (`activation_events.kind`). A closed list so
 * the table only ever holds the steps the business dashboard reads.
 */
export const ACTIVATION_EVENT_KINDS = [
    'onboarding_delivered',
    'onboarding_failed',
    'station_click',
    'recap_auto_enabled',
    'first_play_reminder',
    'admin_feedback_prompt',
    // Recap delivery and opt-out per guild (reason: week/year, or how it
    // was turned off), read against track_history to see who came back.
    'recap_posted',
    'recap_comeback_posted',
    'recap_disabled',
    // One-time tip on steering autoplay, once a guild passes 50 plays.
    'taste_tip',
    // Churn signals (external guilds): why each music session ended
    // (reason: the cause, e.g. autoplay_ran_dry or restart:no_humans) and
    // the guild leave (reason: hours in the guild, plays, last session end).
    'session_ended',
    'guild_left',
    // One-time DM to the top requester of a guild that went quiet
    // (reason: sent/undeliverable/failed), and what they did with it
    // (reason: join, tell:<choice>, reply or optout).
    'dormant_dm_sent',
    'dormant_dm_action',
    // DM to the owner of a guild that removed the bot (reason: sent,
    // undeliverable or failed) and the reason they picked.
    'removal_survey_sent',
    'removal_survey_answer',
    // The recap mix by step (reason: clicked or clicked_year on every
    // click, then armed, armed_played, played, cancelled, armed_no_tracks,
    // armed_failed).
    'recap_mix',
] as const

export type ActivationEventKind = (typeof ACTIVATION_EVENT_KINDS)[number]
