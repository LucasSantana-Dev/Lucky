import { describe, expect, it } from '@jest/globals'
import {
    BOT_CLIENT_ID,
    BOT_INVITE_PERMISSIONS,
    buildBotInviteUrl,
    buildBotAddUrl,
    normalizeLandingSource,
    parseAddState,
    parseAddStateDetails,
} from './invite'

// Discord permission bits, for readable assertions.
const ADMINISTRATOR = 1n << 3n
const VIEW_AUDIT_LOG = 1n << 7n
const VIEW_CHANNEL = 1n << 10n
const SEND_MESSAGES = 1n << 11n
const MANAGE_MESSAGES = 1n << 13n
const EMBED_LINKS = 1n << 14n
const ATTACH_FILES = 1n << 15n
const CONNECT = 1n << 20n
const SPEAK = 1n << 21n

// High-alarm permissions the ADR deliberately escalates on demand rather than
// requesting up front.
const KICK_MEMBERS = 1n << 1n
const BAN_MEMBERS = 1n << 2n
const MANAGE_CHANNELS = 1n << 4n
const MANAGE_GUILD = 1n << 5n
const MANAGE_ROLES = 1n << 28n
const MODERATE_MEMBERS = 1n << 40n
const SET_VOICE_CHANNEL_STATUS = 1n << 48n

describe('bot invite permissions', () => {
    const bits = BigInt(BOT_INVITE_PERMISSIONS)

    // Pinned to the decision rather than to taste: four copies had already
    // drifted apart (#1888, #1894, #1923). Music-only since #2736.
    it('never requests Administrator', () => {
        expect(bits & ADMINISTRATOR).toBe(0n)
    })

    it('requests exactly the music set, Attach Files for the recap card and the voice channel status', () => {
        const expected =
            VIEW_CHANNEL |
            SEND_MESSAGES |
            EMBED_LINKS |
            ATTACH_FILES |
            CONNECT |
            SPEAK |
            SET_VOICE_CHANNEL_STATUS
        expect(bits).toBe(expected)
    })

    // No music command needs these, and asking for them on install was part
    // of why new servers removed the bot within minutes (#2736).
    it.each([
        ['Manage Messages', MANAGE_MESSAGES],
        ['View Audit Log', VIEW_AUDIT_LOG],
    ])('does not request %s', (_label, bit) => {
        expect(bits & bit).toBe(0n)
    })

    // The ADR escalates these on demand: commands needing them check
    // interaction.appPermissions and prompt, rather than the invite asking a
    // server owner to hand them over up front (#1498).
    it.each([
        ['Kick Members', KICK_MEMBERS],
        ['Ban Members', BAN_MEMBERS],
        ['Manage Channels', MANAGE_CHANNELS],
        ['Manage Guild', MANAGE_GUILD],
        ['Manage Roles', MANAGE_ROLES],
        ['Moderate Members', MODERATE_MEMBERS],
    ])('never requests %s up front', (_label, bit) => {
        expect(bits & bit).toBe(0n)
    })
})

describe('buildBotInviteUrl', () => {
    it('targets the Discord OAuth endpoint with the shared permission set', () => {
        expect(buildBotInviteUrl()).toBe(
            `https://discord.com/oauth2/authorize?client_id=${BOT_CLIENT_ID}` +
                `&scope=bot%20applications.commands&permissions=${BOT_INVITE_PERMISSIONS}`,
        )
    })

    // Without applications.commands the bot joins but registers no slash
    // commands, which is the shape of the failure that got the Top.gg
    // verification rejected (#1885).
    it('requests the applications.commands scope', () => {
        expect(buildBotInviteUrl()).toContain(
            'scope=bot%20applications.commands',
        )
    })

    it('accepts a fork client id', () => {
        expect(buildBotInviteUrl('123')).toContain('client_id=123')
    })
})

describe('landing source attribution (#2750)', () => {
    it('accepts allowlisted sources, case-insensitively', () => {
        expect(normalizeLandingSource('topgg')).toBe('topgg')
        expect(normalizeLandingSource(' TopGG ')).toBe('topgg')
        expect(normalizeLandingSource('test')).toBe('unknown')
        expect(normalizeLandingSource('discordbotsgg')).toBe('botsgg')
        expect(normalizeLandingSource('GitHub')).toBe('github')
        expect(normalizeLandingSource('bot')).toBe('bot')
        expect(normalizeLandingSource('recap')).toBe('recap')
        expect(normalizeLandingSource('dashboard')).toBe('dashboard')
    })

    it('ignores punctuation pasted around a source', () => {
        // Prod 2026-11-13: a listing link copied from markdown arrived as
        // `utm_source=discordbotlist` plus a trailing backtick.
        expect(normalizeLandingSource('discordbotlist`')).toBe('discordbotlist')
        expect(normalizeLandingSource('"topgg".')).toBe('topgg')
        expect(normalizeLandingSource('discord-bots-gg')).toBe('botsgg')
    })

    it('collapses anything else to the fallback', () => {
        for (const raw of [
            '',
            'evil',
            '<script>',
            'a'.repeat(500),
            42,
            undefined,
            ['topgg'],
        ]) {
            expect(normalizeLandingSource(raw)).toBe('unknown')
        }
    })

    it('parses only add-flow states', () => {
        expect(parseAddState('src.meta')).toBe('meta')
        expect(parseAddState('src.topgg.Ab3_x-9QzLmN')).toBe('topgg')
        expect(parseAddState('src.nope')).toBe('unknown')
        expect(parseAddState('a'.repeat(64))).toBeNull()
        expect(parseAddState(undefined)).toBeNull()
    })

    it('builds the add URL with unchanged permissions, code flow and state', () => {
        const url = new URL(
            buildBotAddUrl('meta', 'https://x.test/api/auth/callback'),
        )
        expect(url.searchParams.get('permissions')).toBe(BOT_INVITE_PERMISSIONS)
        expect(url.searchParams.get('response_type')).toBe('code')
        expect(url.searchParams.get('state')).toBe('src.meta')
        expect(url.searchParams.get('redirect_uri')).toBe(
            'https://x.test/api/auth/callback',
        )
        expect(url.searchParams.get('scope')).toBe('bot applications.commands')
    })
})

describe('parseAddStateDetails', () => {
    it('reads the source and the click id', () => {
        expect(parseAddStateDetails('src.topgg.Ab3_x-9QzLmN')).toEqual({
            source: 'topgg',
            clickId: 'Ab3_x-9QzLmN',
        })
    })

    it('has no click id for an add that did not go through /invite', () => {
        expect(parseAddStateDetails('src.landing')).toEqual({
            source: 'landing',
            clickId: null,
        })
    })

    it('drops a malformed click id', () => {
        expect(parseAddStateDetails('src.topgg.<script>')?.clickId).toBeNull()
        expect(parseAddStateDetails('src.topgg.ab')?.clickId).toBeNull()
    })

    it('is null for a state that is not an add', () => {
        expect(parseAddStateDetails('a'.repeat(64))).toBeNull()
    })

    it('round-trips with buildBotAddUrl', () => {
        const url = new URL(
            buildBotAddUrl(
                'topgg',
                'https://x.test/cb',
                undefined,
                'Ab3_x-9QzLmN',
            ),
        )
        expect(parseAddStateDetails(url.searchParams.get('state'))).toEqual({
            source: 'topgg',
            clickId: 'Ab3_x-9QzLmN',
        })
    })

    it('leaves a malformed click id out of the URL', () => {
        const url = new URL(
            buildBotAddUrl('topgg', 'https://x.test/cb', undefined, 'a b'),
        )
        expect(url.searchParams.get('state')).toBe('src.topgg')
    })
})
