import { partial } from '../../../tests/utils/partial.js'
import {
    describe,
    it,
    expect,
    jest,
    beforeEach,
    afterEach,
} from '@jest/globals'

const queryRaw = jest.fn<(...a: unknown[]) => Promise<unknown[]>>()
const dmCreate = jest.fn<(a: unknown) => Promise<unknown>>()
const dmUpdate = jest.fn<(a: unknown) => Promise<unknown>>()
const dmUpdateMany = jest.fn<(a: unknown) => Promise<unknown>>()
const dmCount = jest.fn<(a?: unknown) => Promise<number>>()
const dmFindUnique = jest.fn<(a: unknown) => Promise<unknown>>()

jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
    getPrismaClient: () => ({
        $queryRaw: (...a: unknown[]) => queryRaw(...a),
        dormantDm: {
            create: (a: unknown) => dmCreate(a),
            update: (a: unknown) => dmUpdate(a),
            updateMany: (a: unknown) => dmUpdateMany(a),
            count: (a?: unknown) => dmCount(a),
            findUnique: (a: unknown) => dmFindUnique(a),
        },
    }),
}))

const recordActivationEvent =
    jest.fn<(g: unknown, k: string, r?: string) => Promise<boolean>>()
jest.mock('@lucky/shared/services', () => ({
    recordActivationEvent: (g: unknown, k: string, r?: string) =>
        recordActivationEvent(g, k, r),
}))

jest.mock('@lucky/shared/constants', () => ({
    SUPPORT_GUILD_ID: '1541452011466268704',
    SUPPORT_SERVER_INVITE_URL: 'https://discord.gg/support',
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string, vars?: object) =>
        vars ? `${key} ${JSON.stringify(vars)}` : key,
}))

jest.mock('../../utils/general/trackedInviteUrl', () => ({
    buildTrackedCommunityUrl: () => null,
}))

const deliverFeedback = jest.fn<(c: unknown, p: unknown) => Promise<boolean>>()
jest.mock('../feedbackService', () => ({
    deliverFeedback: (c: unknown, p: unknown) => deliverFeedback(c, p),
}))

import {
    DiscordAPIError,
    type ButtonInteraction,
    type Client,
    type Message,
} from 'discord.js'
import {
    buildDormantDm,
    DORMANT_DAILY_CAP,
    DORMANT_DM_BUTTON_PREFIX,
    DormantDmScheduler,
    handleDormantDmButton,
    handleDormantDmReply,
    isDormantDmEnabled,
    findDormantCandidates,
    topArtist,
    sendDormantDm,
} from './dormantDm'

const t = partial((key: string, vars?: object) =>
    vars ? `${key} ${JSON.stringify(vars)}` : key,
)
const GUILD = '1577335998763769898'
const USER = '300000000000000001'

function makeClient(
    opts: { member?: boolean; send?: () => Promise<unknown> } = {},
) {
    const send = jest.fn(opts.send ?? (async () => ({})))
    const member = opts.member === false ? null : { send, user: { bot: false } }
    const guild = {
        id: GUILD,
        name: 'gravity',
        members: {
            fetch: jest.fn(async () => {
                if (!member) throw new Error('unknown member')
                return member
            }),
        },
    }
    const client = {
        guilds: {
            cache: { get: (id: string) => (id === GUILD ? guild : undefined) },
        },
    } as unknown as Client
    return { client, send }
}

beforeEach(() => {
    jest.clearAllMocks()
    delete process.env.DORMANT_DM_ENABLED
    dmCreate.mockResolvedValue({})
    dmUpdate.mockResolvedValue({})
    dmUpdateMany.mockResolvedValue({})
    dmCount.mockResolvedValue(0)
    recordActivationEvent.mockResolvedValue(true)
    deliverFeedback.mockResolvedValue(true)
})

afterEach(() => {
    delete process.env.DORMANT_DM_ENABLED
})

describe('buildDormantDm', () => {
    it('names the server and carries join, tell and opt-out buttons for that guild', () => {
        const dm = buildDormantDm(t, GUILD, 'gravity')
        expect(dm.content).toContain('dormantDm.body')
        expect(dm.content).toContain('gravity')
        const ids = dm.components[0].components.map(
            (b) => (b.toJSON() as { custom_id: string }).custom_id,
        )
        expect(ids).toEqual([
            `${DORMANT_DM_BUTTON_PREFIX}join:${GUILD}`,
            `${DORMANT_DM_BUTTON_PREFIX}tell:${GUILD}`,
            `${DORMANT_DM_BUTTON_PREFIX}optout:${GUILD}`,
        ])
    })
})

describe('sendDormantDm', () => {
    it('claims the person before sending and records the send', async () => {
        const { client, send } = makeClient()
        await expect(
            sendDormantDm(client, { guildId: GUILD, userId: USER }),
        ).resolves.toBe('sent')
        expect(dmCreate).toHaveBeenCalledWith({
            data: { userId: USER, guildId: GUILD, status: 'claimed' },
        })
        expect(send).toHaveBeenCalledTimes(1)
        expect(dmUpdate).toHaveBeenCalledWith({
            where: { userId: USER },
            data: { status: 'sent' },
        })
        expect(recordActivationEvent).toHaveBeenCalledWith(
            GUILD,
            'dormant_dm_sent',
            'sent',
        )
    })

    it('never sends when another process already claimed the person', async () => {
        dmCreate.mockRejectedValue(new Error('unique constraint'))
        const { client, send } = makeClient()
        await expect(
            sendDormantDm(client, { guildId: GUILD, userId: USER }),
        ).resolves.toBe('claimed')
        expect(send).not.toHaveBeenCalled()
    })

    it('skips a person who left the guild, without claiming them', async () => {
        const { client, send } = makeClient({ member: false })
        await expect(
            sendDormantDm(client, { guildId: GUILD, userId: USER }),
        ).resolves.toBe('gone')
        expect(dmCreate).not.toHaveBeenCalled()
        expect(send).not.toHaveBeenCalled()
    })

    it('marks closed DMs as undeliverable and keeps the claim, so it is never retried', async () => {
        const error = new DiscordAPIError(
            { code: 50007, message: 'Cannot send messages to this user' },
            50007,
            403,
            'POST',
            '/channels/x/messages',
            {},
        )
        const { client } = makeClient({
            send: async () => {
                throw error
            },
        })
        await expect(
            sendDormantDm(client, { guildId: GUILD, userId: USER }),
        ).resolves.toBe('undeliverable')
        expect(dmUpdate).toHaveBeenCalledWith({
            where: { userId: USER },
            data: { status: 'undeliverable' },
        })
    })
})

describe('isDormantDmEnabled', () => {
    it('is on by default and off only for false or 0', () => {
        expect(isDormantDmEnabled()).toBe(true)
        process.env.DORMANT_DM_ENABLED = 'false'
        expect(isDormantDmEnabled()).toBe(false)
        process.env.DORMANT_DM_ENABLED = '0'
        expect(isDormantDmEnabled()).toBe(false)
        process.env.DORMANT_DM_ENABLED = 'true'
        expect(isDormantDmEnabled()).toBe(true)
    })
})

describe('DormantDmScheduler', () => {
    const at = (iso: string) => new Date(iso)

    it('does nothing when DORMANT_DM_ENABLED is false', async () => {
        process.env.DORMANT_DM_ENABLED = 'false'
        const scheduler = new DormantDmScheduler({
            clock: () => at('2026-12-07T21:00:00Z'),
        })
        scheduler.start(makeClient().client)
        await scheduler.tick()
        scheduler.stop()
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it('waits for the send hour and runs once a day', async () => {
        process.env.DORMANT_DM_ENABLED = 'true'
        let now = at('2026-12-07T19:00:00Z')
        const scheduler = new DormantDmScheduler({ clock: () => now })
        const { client } = makeClient()
        ;(scheduler as unknown as { client: Client }).client = client
        queryRaw.mockResolvedValue([])
        await scheduler.tick()
        expect(queryRaw).not.toHaveBeenCalled()
        now = at('2026-12-07T20:05:00Z')
        await scheduler.tick()
        now = at('2026-12-07T21:05:00Z')
        await scheduler.tick()
        expect(queryRaw).toHaveBeenCalledTimes(1)
    })

    it('stops at the daily cap', async () => {
        process.env.DORMANT_DM_ENABLED = 'true'
        const scheduler = new DormantDmScheduler({
            clock: () => at('2026-12-07T20:05:00Z'),
        })
        const { client, send } = makeClient()
        ;(scheduler as unknown as { client: Client }).client = client
        dmCount
            .mockResolvedValueOnce(0)
            .mockResolvedValueOnce(DORMANT_DAILY_CAP - 1)
        queryRaw.mockResolvedValue([
            { guildId: GUILD, userId: USER },
            { guildId: GUILD, userId: '300000000000000002' },
        ])
        await scheduler.tick()
        expect(send).toHaveBeenCalledTimes(1)
    })
})

function makeButton(customId: string) {
    const reply = jest.fn(async (_a: unknown) => ({}))
    return {
        interaction: {
            customId,
            id: 'i-1',
            user: { id: USER },
            client: makeClient().client,
            reply,
        } as unknown as ButtonInteraction,
        reply,
    }
}

describe('handleDormantDmButton', () => {
    it('answers join with the support invite and records it', async () => {
        const { interaction, reply } = makeButton(
            `${DORMANT_DM_BUTTON_PREFIX}join:${GUILD}`,
        )
        await handleDormantDmButton(interaction)
        expect(reply).toHaveBeenCalledWith(
            expect.objectContaining({
                content: expect.stringContaining('https://discord.gg/support'),
            }),
        )
        expect(recordActivationEvent).toHaveBeenCalledWith(
            GUILD,
            'dormant_dm_action',
            'join',
        )
    })

    it('stores the opt-out for the person', async () => {
        const { interaction, reply } = makeButton(
            `${DORMANT_DM_BUTTON_PREFIX}optout:${GUILD}`,
        )
        await handleDormantDmButton(interaction)
        expect(dmUpdateMany).toHaveBeenCalledWith({
            where: { userId: USER },
            data: { optedOutAt: expect.any(Date) },
        })
        expect(reply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'dormantDm.optedOut' }),
        )
    })

    it('ignores a malformed id', async () => {
        const { interaction, reply } = makeButton(
            `${DORMANT_DM_BUTTON_PREFIX}join:not-a-guild`,
        )
        await handleDormantDmButton(interaction)
        expect(reply).not.toHaveBeenCalled()
    })
})

describe('handleDormantDmReply', () => {
    function makeMessage(content: string, guild: unknown = null) {
        const reply = jest.fn(async (_a: unknown) => ({}))
        return {
            message: {
                guild,
                content,
                author: { id: USER, bot: false },
                client: makeClient().client,
                reply,
            } as unknown as Message,
            reply,
        }
    }

    it('forwards a reply from someone who got the DM and acks once', async () => {
        dmFindUnique.mockResolvedValue({
            userId: USER,
            guildId: GUILD,
            status: 'sent',
        })
        const first = makeMessage('o bot caía toda hora')
        await expect(handleDormantDmReply(first.message)).resolves.toBe(true)
        expect(deliverFeedback).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                guildId: GUILD,
                text: expect.stringContaining('o bot caía toda hora'),
            }),
        )
        expect(first.reply).toHaveBeenCalledWith('dormantDm.replyReceived')
        const second = makeMessage('e mais uma coisa')
        await handleDormantDmReply(second.message)
        expect(second.reply).not.toHaveBeenCalled()
    })

    it('ignores DMs from people this feature never wrote to', async () => {
        dmFindUnique.mockResolvedValue(null)
        const { message } = makeMessage('oi')
        await expect(handleDormantDmReply(message)).resolves.toBe(false)
        expect(deliverFeedback).not.toHaveBeenCalled()
    })

    it('ignores guild messages', async () => {
        const { message } = makeMessage('oi', { id: GUILD })
        await expect(handleDormantDmReply(message)).resolves.toBe(false)
        expect(dmFindUnique).not.toHaveBeenCalled()
    })
})

describe('findDormantCandidates and topArtist', () => {
    it('returns the rows of the dormant query', async () => {
        queryRaw.mockResolvedValue([{ guildId: GUILD, userId: USER }])
        await expect(
            findDormantCandidates(new Date('2026-12-07T20:00:00Z')),
        ).resolves.toEqual([{ guildId: GUILD, userId: USER }])
    })

    it('gives the top artist, or null when there is none or the read fails', async () => {
        queryRaw.mockResolvedValueOnce([{ author: 'Rosalía' }])
        await expect(topArtist(GUILD)).resolves.toBe('Rosalía')
        queryRaw.mockResolvedValueOnce([])
        await expect(topArtist(GUILD)).resolves.toBeNull()
        queryRaw.mockRejectedValueOnce(new Error('db'))
        await expect(topArtist(GUILD)).resolves.toBeNull()
    })
})

describe('tell form', () => {
    function makeTell(
        opts: { reason?: string; comeBack?: string | null } = {},
    ) {
        const editReply = jest.fn(async (_a: unknown) => ({}))
        const submit = {
            locale: 'pt-BR',
            deferReply: jest.fn(async (_a: unknown) => ({})),
            editReply,
            fields: {
                getStringSelectValues: () => [opts.reason ?? 'stuck'],
                getTextInputValue: () => {
                    if (opts.comeBack === null) throw new Error('missing')
                    return opts.comeBack ?? ''
                },
            },
        }
        const showModal = jest.fn(async (_a: unknown) => ({}))
        const interaction = {
            customId: `${DORMANT_DM_BUTTON_PREFIX}tell:${GUILD}`,
            id: 'i-2',
            user: { id: USER },
            client: makeClient().client,
            reply: jest.fn(async (_a: unknown) => ({})),
            showModal,
            awaitModalSubmit: jest.fn(async () => submit),
        } as unknown as ButtonInteraction
        return { interaction, editReply, showModal }
    }

    it('stores the answer as feedback and thanks with the top artist', async () => {
        queryRaw.mockResolvedValue([{ author: 'Rosalía' }])
        const { interaction, editReply, showModal } = makeTell({
            reason: 'stuck',
            comeBack: 'fila travando',
        })
        await handleDormantDmButton(interaction)
        expect(showModal).toHaveBeenCalled()
        expect(deliverFeedback).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                guildId: GUILD,
                category: 'bug',
                text: '[dormant DM] stuck\n\nfila travando',
            }),
        )
        expect(recordActivationEvent).toHaveBeenCalledWith(
            GUILD,
            'dormant_dm_action',
            'tell:stuck',
        )
        expect(editReply).toHaveBeenCalledWith(
            expect.stringContaining('dormantDm.thanksArtist'),
        )
    })

    it('works without the optional text and without an artist', async () => {
        queryRaw.mockResolvedValue([])
        const { interaction, editReply } = makeTell({
            reason: 'pause',
            comeBack: null,
        })
        await handleDormantDmButton(interaction)
        expect(deliverFeedback).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                category: 'other',
                text: '[dormant DM] pause',
            }),
        )
        expect(editReply).toHaveBeenCalledWith('dormantDm.thanks')
    })

    it('drops a forged reason', async () => {
        const { interaction } = makeTell({ reason: 'hack' })
        await handleDormantDmButton(interaction)
        expect(deliverFeedback).not.toHaveBeenCalled()
    })
})

describe('scheduler edges', () => {
    it('stops when the pilot cap is reached', async () => {
        process.env.DORMANT_DM_ENABLED = 'true'
        const scheduler = new DormantDmScheduler({
            clock: () => new Date('2026-12-07T20:05:00Z'),
        })
        ;(scheduler as unknown as { client: Client }).client =
            makeClient().client
        dmCount.mockResolvedValue(30)
        await scheduler.tick()
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it('records a non-DM failure as failed', async () => {
        const { client } = makeClient({
            send: async () => {
                throw new Error('boom')
            },
        })
        await expect(
            sendDormantDm(client, { guildId: GUILD, userId: USER }),
        ).resolves.toBe('failed')
    })
})
