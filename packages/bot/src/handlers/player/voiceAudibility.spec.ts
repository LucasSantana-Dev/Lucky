import { ChannelType, PermissionFlagsBits } from 'discord.js'

const debugLogMock = jest.fn()
const warnLogMock = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    // The real log context store: voice handlers run in their guild's context.
    ...jest.requireActual<object>('@lucky/shared/utils/general/log/context'),
    debugLog: (...args: unknown[]) => debugLogMock(...args),
    warnLog: (...args: unknown[]) => warnLogMock(...args),
}))

jest.mock('../../utils/general/embeds', () => ({
    createWarningEmbed: (title: string, body: string) => ({ title, body }),
}))

const translatorForInteractionMock = jest.fn()
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) =>
        translatorForInteractionMock(...args),
}))

const scheduleRefreshMock = jest.fn()
jest.mock('./nowPlayingDisplay', () => ({
    scheduleNowPlayingRefresh: (...args: unknown[]) =>
        scheduleRefreshMock(...args),
}))

import { translatorFor } from '../../i18n'
import { ensureAudible } from '../../utils/music/audibility'
import { setupVoiceAudibilityCheck } from './voiceAudibility'
import {
    markGuildHandedOut,
    markGuildReceived,
    resetGuildHandoverStateForTests,
} from '../../services/handover/guildHandoverState'
import { setStandby } from '../../services/handover/handoverState'

type StateOptions = {
    channelType?: ChannelType | null
    channelId?: string | null
    serverMute?: boolean
    permissions?: bigint[]
    hasMe?: boolean
    memberId?: string
    setMute?: () => Promise<void>
}

const buildState = ({
    channelType = ChannelType.GuildVoice,
    channelId = 'voice-1',
    serverMute = false,
    permissions = [PermissionFlagsBits.Speak],
    hasMe = true,
    memberId = 'bot-user-id',
    setMute = async () => undefined,
}: StateOptions = {}) => {
    const granted = new Set(permissions)
    const setMuteMock = jest.fn(setMute)
    const state = {
        member: { id: memberId },
        channelId,
        channel:
            channelType === null || channelId === null
                ? null
                : { type: channelType, id: channelId },
        serverMute,
        guild: {
            id: 'guild-1',
            name: 'Test Guild',
            members: {
                me: hasMe
                    ? {
                          permissionsIn: () => ({
                              has: (flag: bigint) => granted.has(flag),
                          }),
                      }
                    : null,
            },
        },
        setMute: setMuteMock,
    }
    return { state: state as any, setMuteMock }
}

describe('ensureAudible', () => {
    beforeEach(() => jest.clearAllMocks())

    it('leaves stage channels to the stage handler', () => {
        const { state } = buildState({
            channelType: ChannelType.GuildStageVoice,
            permissions: [],
        })
        expect(ensureAudible(state)).toBe('not-applicable')
    })

    it('is not applicable without a cached bot member', () => {
        const { state } = buildState({ hasMe: false })
        expect(ensureAudible(state)).toBe('not-applicable')
    })

    it('reports a channel that denies Speak', () => {
        const { state } = buildState({ permissions: [] })
        expect(ensureAudible(state)).toBe('no-speak')
    })

    it('is audible with Speak and no server mute', () => {
        const { state } = buildState()
        expect(ensureAudible(state)).toBe('audible')
    })

    it('reports both causes when Speak is denied and it is muted', () => {
        const { state } = buildState({ serverMute: true, permissions: [] })
        expect(ensureAudible(state)).toBe('no-speak-muted')
    })

    it('never lifts a moderator mute, even holding Mute Members', () => {
        const { state, setMuteMock } = buildState({
            serverMute: true,
            permissions: [
                PermissionFlagsBits.Speak,
                PermissionFlagsBits.MuteMembers,
            ],
        })
        expect(ensureAudible(state)).toBe('server-muted')
        expect(setMuteMock).not.toHaveBeenCalled()
    })
})

describe('setupVoiceAudibilityCheck', () => {
    const buildClient = (send = jest.fn(async () => undefined)) => {
        const listeners: Array<(o: any, n: any) => Promise<void>> = []
        const queue = {
            guild: { id: 'guild-1' },
            metadata: { channel: { send } },
        }
        const client = {
            user: { id: 'bot-user-id' },
            player: { nodes: { get: jest.fn(() => queue) } },
            on: jest.fn((event: string, handler: any) => {
                if (event === 'voiceStateUpdate') listeners.push(handler)
            }),
        }
        setupVoiceAudibilityCheck(client as any)
        return { listeners, send }
    }

    beforeEach(() => {
        jest.clearAllMocks()
        translatorForInteractionMock.mockResolvedValue(translatorFor('en'))
    })

    it('ignores other members', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ memberId: 'someone', permissions: [] })
        await listeners[0]({ channelId: null, serverMute: false }, state)
        expect(send).not.toHaveBeenCalled()
    })

    it('leaves a guild handed to the deploy standby to the standby', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ permissions: [] })
        markGuildHandedOut('guild-1')
        try {
            await listeners[0]({ channelId: null, serverMute: false }, state)
        } finally {
            resetGuildHandoverStateForTests()
        }
        expect(send).not.toHaveBeenCalled()
    })

    it('on a standby, checks only a guild it received', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ permissions: [] })
        setStandby(true)
        try {
            await listeners[0]({ channelId: null, serverMute: false }, state)
            expect(send).not.toHaveBeenCalled()
            markGuildReceived('guild-1')
            await listeners[0]({ channelId: null, serverMute: false }, state)
        } finally {
            setStandby(false)
            resetGuildHandoverStateForTests()
        }
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('tells the channel when it joins without Speak', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ permissions: [] })
        await listeners[0]({ channelId: null, serverMute: false }, state)
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith({
            embeds: [
                expect.objectContaining({
                    title: "🔇 I can't be heard in this channel",
                    body: expect.stringContaining('Allow **Speak**'),
                }),
            ],
        })
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'voice: bot cannot be heard (no-speak)',
            }),
        )
    })

    it('tells the channel when a moderator server-mutes it mid-session', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ serverMute: true })
        await listeners[0]({ channelId: 'voice-1', serverMute: false }, state)
        expect(send).toHaveBeenCalledTimes(1)
        expect(send).toHaveBeenCalledWith({
            embeds: [
                expect.objectContaining({
                    title: "🔇 I'm server-muted",
                    body: expect.stringContaining('turn off **Server Mute**'),
                }),
            ],
        })
    })

    it.each([
        [
            'no-speak',
            { permissions: [] },
            'Ninguém me ouve',
            'Libere **Falar**',
        ],
        [
            'no-speak-muted',
            { permissions: [], serverMute: true },
            'Ninguém me ouve',
            '**Silenciar no servidor**',
        ],
        [
            'server-muted',
            { serverMute: true },
            'Fui silenciado',
            '**Silenciar no servidor**',
        ],
    ])(
        'explains %s in the language of the server',
        async (_outcome, options, title, body) => {
            translatorForInteractionMock.mockResolvedValue(
                translatorFor('pt-BR'),
            )
            const { listeners, send } = buildClient()
            const { state } = buildState(options)
            await listeners[0]({ channelId: null, serverMute: false }, state)
            expect(translatorForInteractionMock).toHaveBeenCalledWith({
                guildId: 'guild-1',
                guild: { id: 'guild-1' },
            })
            expect(send).toHaveBeenCalledWith({
                embeds: [
                    {
                        title: expect.stringContaining(title),
                        body: expect.stringContaining(body),
                    },
                ],
            })
        },
    )

    it('checks the new channel when moved between voice channels', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ channelId: 'voice-2', permissions: [] })
        await listeners[0]({ channelId: 'voice-1', serverMute: false }, state)
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ channelId: 'voice-2' }),
            }),
        )
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('stays quiet on unrelated updates in the same channel', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ permissions: [] })
        await listeners[0]({ channelId: 'voice-1', serverMute: false }, state)
        expect(send).not.toHaveBeenCalled()
    })

    it.each([
        ['muted', false, true],
        ['unmuted', true, false],
    ])('redraws the panel once it is %s', async (_name, before, after) => {
        const { listeners } = buildClient()
        const { state } = buildState({ serverMute: after })
        await listeners[0]({ channelId: 'voice-1', serverMute: before }, state)
        expect(scheduleRefreshMock).toHaveBeenCalledTimes(1)
        expect(scheduleRefreshMock).toHaveBeenCalledWith(
            expect.objectContaining({ guild: { id: 'guild-1' } }),
        )
    })

    it('leaves the panel alone when the mute did not change', async () => {
        const { listeners } = buildClient()
        const { state } = buildState({ serverMute: true })
        await listeners[0]({ channelId: 'voice-1', serverMute: true }, state)
        expect(scheduleRefreshMock).not.toHaveBeenCalled()
    })

    it('ignores a disconnect', async () => {
        const { listeners, send } = buildClient()
        const { state } = buildState({ channelId: null })
        await listeners[0]({ channelId: 'voice-1', serverMute: false }, state)
        expect(send).not.toHaveBeenCalled()
    })
})
