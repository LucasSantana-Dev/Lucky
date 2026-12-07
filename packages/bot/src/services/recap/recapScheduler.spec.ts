import {
    ButtonStyle,
    ChannelType,
    ComponentType,
    MessageFlags,
    MessageFlagsBitField,
    PermissionFlagsBits,
    PermissionsBitField,
} from 'discord.js'

type AnyFn = (...args: any[]) => any
const listDueRecapsMock = jest.fn()
const claimRecapWeekMock = jest.fn()
const releaseRecapWeekMock = jest.fn()
const disableRecapMock = jest.fn()
const claimRecapComebackMock = jest.fn()
const getWeeklyRecapMock = jest.fn()
const renderRecapCardMock = jest.fn()
const fallbackIncMock = jest.fn()
const fallbackLabelsMock = jest.fn(() => ({ inc: fallbackIncMock }))
const cardPostedIncMock = jest.fn()
const warnLogMock = jest.fn()
const infoLogMock = jest.fn()
const errorLogMock = jest.fn()
const archiveRecapWeeksMock = jest.fn()
const getYearRecapMock = jest.fn()
const recordActivationEventMock = jest.fn()
const getRecapHighlightsMock = jest.fn()
const countWeekVotesMock = jest.fn(async () => ({ votes: 0, voters: 0 }))
const claimRecapYearMock = jest.fn()
const releaseRecapYearMock = jest.fn()
const scheduledRecapSendMock = jest.fn()
const renderMonthCardMock = jest.fn()
const loadRecapIdeasMock = jest.fn(async (): Promise<unknown[]> => [])

jest.mock('../feedbackService', () => ({
    buildFeedbackReportCustomId: (name: string) => `feedback_report:${name}:`,
}))
jest.mock('./recapStore', () => ({
    listDueRecaps: (...a: unknown[]) => listDueRecapsMock(...a),
    claimRecapWeek: (...a: unknown[]) => claimRecapWeekMock(...a),
    releaseRecapWeek: (...a: unknown[]) => releaseRecapWeekMock(...a),
    disableRecap: (...a: unknown[]) => disableRecapMock(...a),
    claimRecapComeback: (...a: unknown[]) => claimRecapComebackMock(...a),
    claimRecapYear: (...a: unknown[]) => claimRecapYearMock(...a),
    releaseRecapYear: (...a: unknown[]) => releaseRecapYearMock(...a),
}))

jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    getYearRecap: (...a: unknown[]) => getYearRecapMock(...a),
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
    getRecapHighlights: (...a: unknown[]) => getRecapHighlightsMock(...a),
    countWeekVotes: (...a: unknown[]) =>
        (countWeekVotesMock as (...b: unknown[]) => unknown)(...a),
}))

jest.mock('@lucky/shared/utils', () => ({
    debugLog: jest.fn(),
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    infoLog: (...a: unknown[]) => infoLogMock(...a),
    warnLog: (...a: unknown[]) => warnLogMock(...a),
}))

jest.mock('./recapSendTime', () => ({
    scheduledRecapSend: (...a: unknown[]) => scheduledRecapSendMock(...a),
}))

jest.mock('./recapArchive', () => ({
    archiveRecapWeeks: (...a: unknown[]) => archiveRecapWeeksMock(...a),
}))

const sweepAchievementsMock = jest.fn()
jest.mock('../achievements/achievementSweep', () => ({
    sweepAchievements: (...a: unknown[]) => sweepAchievementsMock(...a),
}))

jest.mock('./recapCard', () => ({
    renderRecapCard: (...a: unknown[]) => renderRecapCardMock(...a),
}))

jest.mock('../../utils/monitoring/prometheus', () => ({
    recapCardPostedTotal: { inc: () => cardPostedIncMock() },
    renderFallbackTotal: {
        labels: (...a: Parameters<typeof fallbackLabelsMock>) =>
            fallbackLabelsMock(...a),
    },
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
    languageForInteraction: async () => 'pt-BR',
}))

jest.mock('../ideaVote/ideaVote', () => ({
    ...jest.requireActual('../ideaVote/ideaVote'),
    loadRecapIdeas: () => loadRecapIdeasMock(),
}))

const refreshOldLayoutMock = jest.fn(async (): Promise<boolean> => true)
jest.mock('./recapRefresh', () => ({
    ...jest.requireActual('./recapRefresh'),
    refreshOldLayout: (...a: unknown[]) =>
        (refreshOldLayoutMock as (...b: unknown[]) => unknown)(...a),
}))

jest.mock('./recapMonth', () => ({
    ...jest.requireActual('./recapMonth'),
    renderMonthCard: (...a: unknown[]) => renderMonthCardMock(...a),
}))

import {
    getPreviousRecap,
    RecapScheduler,
    recapMinPlaysFor,
    resolveRecapChannel,
} from './recapScheduler'
import { recapWindow } from './recapWindow'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'

type Json = Record<string, any>
/** Every component of a Components V2 message, nested ones included. */
function parts(message: { components?: Array<{ toJSON(): Json }> }): Json[] {
    const out: Json[] = []
    const walk = (c: Json) => {
        out.push(c)
        for (const child of c.components ?? []) walk(child)
        if (c.accessory) walk(c.accessory)
    }
    for (const c of message.components ?? []) walk(c.toJSON())
    return out
}
const textOf = (m: any) =>
    parts(m)
        .filter((c) => c.type === ComponentType.TextDisplay)
        .map((c) => c.content)
        .join('\n')
const imagesOf = (m: any) =>
    parts(m)
        .filter((c) => c.type === ComponentType.MediaGallery)
        .flatMap((c) => c.items.map((i: Json) => i.media.url))
const buttonsOf = (m: any) =>
    parts(m).filter((c) => c.type === ComponentType.Button)

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1])
const ATTACH_PERMS = ALL_RECAP_PERMS_FOR_CARD()

function ALL_RECAP_PERMS_FOR_CARD() {
    return [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
    ]
}

const NOW = new Date('2026-10-11T18:20:00.000Z')
const BOUNDARY = new Date('2026-10-11T18:00:00.000Z')

function recap(plays: number) {
    return {
        schemaVersion: 1,
        guildId: 'g-1',
        from: '2026-10-04T18:00:00.000Z',
        to: '2026-10-11T18:00:00.000Z',
        plays,
        skips: 0,
        autoplayPlays: 0,
        listenedSeconds: 0,
        topTracks: [],
        topArtists: [],
    }
}

const ALL_RECAP_PERMS = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.EmbedLinks,
]

function makeClient(
    channel: unknown,
    {
        perms = ALL_RECAP_PERMS,
        fetchError,
        me = {},
        fetchMe = jest.fn().mockRejectedValue(new Error('gateway')),
        joinedTimestamp,
    }: {
        perms?: bigint[]
        fetchError?: unknown
        me?: unknown
        fetchMe?: AnyFn
        joinedTimestamp?: number
    } = {},
) {
    const send = jest.fn().mockResolvedValue(undefined)
    const ch =
        channel === 'text'
            ? {
                  type: ChannelType.GuildText,
                  id: 'c-1',
                  send,
                  permissionsFor: () => new PermissionsBitField(perms),
              }
            : channel
    const fetch = fetchError
        ? jest.fn().mockRejectedValue(fetchError)
        : jest.fn().mockResolvedValue(ch)
    const guild = {
        id: 'g-1',
        joinedTimestamp,
        members: { me, fetchMe },
        channels: { fetch },
    }
    const client = {
        guilds: {
            cache: { get: (id: string) => (id === 'g-1' ? guild : undefined) },
        },
    }
    return { client, send }
}

async function runTick(client: unknown) {
    const scheduler = new RecapScheduler({ clock: () => NOW })
    ;(scheduler as unknown as { client: unknown }).client = client
    await scheduler.tick()
}

describe('RecapScheduler (#2678)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.RECAP_RENDER_ENABLED
        renderRecapCardMock.mockResolvedValue({ ok: true, jpeg: JPEG })
        listDueRecapsMock.mockResolvedValue([
            { guildId: 'g-1', channelId: 'c-1' },
        ])
        claimRecapWeekMock.mockResolvedValue(true)
        claimRecapComebackMock.mockResolvedValue(true)
        disableRecapMock.mockResolvedValue(true)
        archiveRecapWeeksMock.mockResolvedValue({ written: 0, failed: 0 })
        sweepAchievementsMock.mockResolvedValue({
            awarded: 0,
            checked: 0,
            failed: 0,
        })
        scheduledRecapSendMock.mockImplementation(
            async (_guildId: string, boundary: Date) => boundary,
        )
        renderMonthCardMock.mockResolvedValue({
            jpeg: JPEG,
            plays: 140,
            name: 'outubro',
        })
    })

    describe('server portrait of the month', () => {
        // Sunday 2026-10-25 is October's last: the next one is in November.
        const LAST_SUNDAY = new Date('2026-10-25T18:20:00.000Z')

        async function tickAt(client: unknown, now: Date) {
            const scheduler = new RecapScheduler({ clock: () => now })
            ;(scheduler as unknown as { client: unknown }).client = client
            await scheduler.tick()
        }

        it('rides in the weekly recap message on the month last Sunday', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await tickAt(client, LAST_SUNDAY)

            expect(renderMonthCardMock).toHaveBeenCalledWith(
                expect.objectContaining({ id: 'g-1' }),
                {
                    from: new Date('2026-10-01T00:00:00.000Z'),
                    to: new Date('2026-10-25T18:00:00.000Z'),
                },
                expect.any(Function),
                'pt-BR',
            )
            expect(send).toHaveBeenCalledTimes(2)
            const call = send.mock.calls[0][0]
            expect(call.flags).toBe(MessageFlags.IsComponentsV2)
            expect(imagesOf(call)).toEqual([
                'attachment://recap.jpg',
                'attachment://retrato-do-mes.jpg',
            ])
            expect(call.files.map((f: any) => f.name)).toEqual([
                'recap.jpg',
                'retrato-do-mes.jpg',
            ])
            expect(call.allowedMentions).toEqual({ parse: [] })
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'recap: posted',
                    data: expect.objectContaining({ monthCard: true }),
                }),
            )
        })

        it('logs the portrait as not sent when the text retry drops it', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValueOnce(
                Object.assign(new Error('perm'), { code: 50013 }),
            )

            await tickAt(client, LAST_SUNDAY)

            expect(send).toHaveBeenCalledTimes(3)
            expect(send.mock.calls[1][0].files).toBeUndefined()
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'recap: posted',
                    data: expect.objectContaining({ monthCard: false }),
                }),
            )
        })

        it('posts the recap alone when the portrait cannot be drawn', async () => {
            renderMonthCardMock.mockResolvedValue(null)
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await tickAt(client, LAST_SUNDAY)

            const call = send.mock.calls[0][0]
            expect(imagesOf(call)).toEqual(['attachment://recap.jpg'])
            expect(call.files.map((f: any) => f.name)).toEqual(['recap.jpg'])
        })

        it('is left out on any other Sunday', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(renderMonthCardMock).not.toHaveBeenCalled()
            expect(imagesOf(send.mock.calls[0][0])).toEqual([
                'attachment://recap.jpg',
            ])
        })

        it('is left out without Attach Files or on a quiet week', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            await tickAt(makeClient('text').client, LAST_SUNDAY)
            getWeeklyRecapMock.mockResolvedValue(recap(2))
            await tickAt(
                makeClient('text', { perms: ATTACH_PERMS }).client,
                LAST_SUNDAY,
            )

            expect(renderMonthCardMock).not.toHaveBeenCalled()
        })
    })

    describe("guild's listening hour", () => {
        it('waits, without claiming the week, until the hour comes', async () => {
            scheduledRecapSendMock.mockResolvedValue(
                new Date('2026-10-12T02:00:00.000Z'),
            )
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(scheduledRecapSendMock).toHaveBeenCalledWith('g-1', BOUNDARY)
            expect(claimRecapWeekMock).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        outcomes: { waiting: 1 },
                    }),
                }),
            )
        })

        it('posts once the hour has come', async () => {
            scheduledRecapSendMock.mockResolvedValue(
                new Date('2026-10-11T18:00:00.000Z'),
            )
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(2)
        })

        it('reads the hour once per guild per week', async () => {
            let now = NOW
            scheduledRecapSendMock.mockResolvedValue(
                new Date('2026-10-11T20:00:00.000Z'),
            )
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const scheduler = new RecapScheduler({ clock: () => now })
            const { client, send } = makeClient('text')
            ;(scheduler as unknown as { client: unknown }).client = client

            await scheduler.tick()
            now = new Date('2026-10-11T19:20:00.000Z')
            await scheduler.tick()
            expect(send).not.toHaveBeenCalled()
            now = new Date('2026-10-11T20:20:00.000Z')
            await scheduler.tick()

            expect(scheduledRecapSendMock).toHaveBeenCalledTimes(1)
            expect(send).toHaveBeenCalledTimes(2)
        })
    })

    describe('achievements sweep', () => {
        it('runs after the archive, once per boundary', async () => {
            listDueRecapsMock.mockResolvedValue([])
            const scheduler = new RecapScheduler({ clock: () => NOW })
            ;(scheduler as unknown as { client: unknown }).client =
                makeClient('text').client

            await scheduler.tick()
            await scheduler.tick()

            expect(sweepAchievementsMock).toHaveBeenCalledTimes(1)
            expect(sweepAchievementsMock).toHaveBeenCalledWith(BOUNDARY, NOW)
            expect(
                sweepAchievementsMock.mock.invocationCallOrder[0],
            ).toBeGreaterThan(archiveRecapWeeksMock.mock.invocationCallOrder[0])
        })

        it('tries again on the next tick after a failure', async () => {
            listDueRecapsMock.mockResolvedValue([])
            const scheduler = new RecapScheduler({ clock: () => NOW })
            ;(scheduler as unknown as { client: unknown }).client =
                makeClient('text').client
            sweepAchievementsMock.mockRejectedValueOnce(new Error('db'))

            await scheduler.tick()
            await scheduler.tick()

            expect(sweepAchievementsMock).toHaveBeenCalledTimes(2)
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'achievements: weekly sweep failed',
                }),
            )
        })
    })

    describe('weekly archive', () => {
        it('tries again on the next tick when some guilds failed', async () => {
            listDueRecapsMock.mockResolvedValue([])
            const scheduler = new RecapScheduler({ clock: () => NOW })
            ;(scheduler as unknown as { client: unknown }).client =
                makeClient('text').client
            archiveRecapWeeksMock
                .mockResolvedValueOnce({ written: 1, failed: 1 })
                .mockResolvedValueOnce({ written: 1, failed: 0 })

            await scheduler.tick()
            await scheduler.tick()
            await scheduler.tick()

            expect(archiveRecapWeeksMock).toHaveBeenCalledTimes(2)
        })

        it('stores the weeks after posting, once per boundary', async () => {
            const scheduler = new RecapScheduler({ clock: () => NOW })
            const { client, send } = makeClient('text')
            ;(scheduler as unknown as { client: unknown }).client = client
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            archiveRecapWeeksMock.mockResolvedValue({ written: 3, failed: 0 })

            await scheduler.tick()
            await scheduler.tick()

            expect(archiveRecapWeeksMock).toHaveBeenCalledTimes(1)
            expect(archiveRecapWeeksMock).toHaveBeenCalledWith(BOUNDARY, NOW)
            expect(
                archiveRecapWeeksMock.mock.invocationCallOrder[0],
            ).toBeGreaterThan(send.mock.invocationCallOrder[0])
            expect(infoLogMock).toHaveBeenCalledWith({
                message: 'recap: weeks archived',
                data: {
                    boundary: BOUNDARY.toISOString(),
                    written: 3,
                    failed: 0,
                },
            })
        })

        it('retries on the next tick after a failure, without stopping posts', async () => {
            const scheduler = new RecapScheduler({ clock: () => NOW })
            const { client, send } = makeClient('text')
            ;(scheduler as unknown as { client: unknown }).client = client
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            archiveRecapWeeksMock
                .mockRejectedValueOnce(new Error('db'))
                .mockResolvedValueOnce({ written: 0, failed: 0 })

            await scheduler.tick()
            // The failing tick still posted the recap.
            expect(send).toHaveBeenCalledTimes(2)
            await scheduler.tick()

            expect(archiveRecapWeeksMock).toHaveBeenCalledTimes(2)
            expect(errorLogMock).toHaveBeenCalledWith(
                expect.objectContaining({ message: 'recap: archive failed' }),
            )
        })
    })

    it('asks for guilds due since the latest Sunday 18:00 UTC', async () => {
        listDueRecapsMock.mockResolvedValue([])
        await runTick(makeClient('text').client)

        expect(listDueRecapsMock).toHaveBeenCalledWith(BOUNDARY)
    })

    it('claims the week, then posts it without pinging anyone', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(getWeeklyRecapMock).toHaveBeenCalledWith(
            'g-1',
            new Date('2026-10-04T18:00:00.000Z'),
            BOUNDARY,
            recapIdentity,
        )
        expect(claimRecapWeekMock).toHaveBeenCalledWith(
            'g-1',
            'c-1',
            BOUNDARY,
            NOW,
        )
        expect(send).toHaveBeenCalledTimes(2)
        expect(send.mock.calls[0][0]).toEqual(
            expect.objectContaining({ allowedMentions: { parse: [] } }),
        )
    })

    it('compares the week with the one before it', async () => {
        getWeeklyRecapMock
            .mockResolvedValueOnce(recap(12))
            .mockResolvedValueOnce(recap(10))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(getWeeklyRecapMock).toHaveBeenNthCalledWith(
            2,
            'g-1',
            new Date('2026-09-27T18:00:00.000Z'),
            new Date('2026-10-04T18:00:00.000Z'),
            recapIdentity,
        )
        expect(textOf(send.mock.calls[0][0])).toContain('music.recap.trendUp')
    })

    it('still posts, without the comparison, when last week cannot be read', async () => {
        getWeeklyRecapMock
            .mockResolvedValueOnce(recap(12))
            .mockRejectedValueOnce(new Error('db'))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(send).toHaveBeenCalledTimes(2)
        expect(textOf(send.mock.calls[0][0])).not.toMatch(/music\.recap\.trend/)
    })

    it('logs the top.gg votes of the week once per boundary', async () => {
        countWeekVotesMock.mockResolvedValueOnce({ votes: 9, voters: 6 })
        listDueRecapsMock.mockResolvedValue([])
        const scheduler = new RecapScheduler({ clock: () => NOW })
        ;(scheduler as unknown as { client: unknown }).client =
            makeClient('text').client

        await scheduler.tick()
        await scheduler.tick()

        expect(countWeekVotesMock).toHaveBeenCalledTimes(1)
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'topgg: votes this week',
                data: expect.objectContaining({ votes: 9, voters: 6 }),
            }),
        )
    })

    it('retries the weekly vote count on the next tick after a failure', async () => {
        countWeekVotesMock
            .mockRejectedValueOnce(new Error('db down'))
            .mockResolvedValueOnce({ votes: 4, voters: 3 })
        listDueRecapsMock.mockResolvedValue([])
        const scheduler = new RecapScheduler({ clock: () => NOW })
        ;(scheduler as unknown as { client: unknown }).client =
            makeClient('text').client

        await scheduler.tick()

        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'topgg: weekly vote count failed',
            }),
        )
        expect(infoLogMock).not.toHaveBeenCalledWith(
            expect.objectContaining({ message: 'topgg: votes this week' }),
        )

        await scheduler.tick()

        expect(countWeekVotesMock).toHaveBeenCalledTimes(2)
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'topgg: votes this week',
                data: expect.objectContaining({ votes: 4, voters: 3 }),
            }),
        )
    })

    it('names the DJs of the week without pinging them', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        getRecapHighlightsMock.mockResolvedValueOnce({
            djs: [{ userId: '111', requests: 7 }],
            milestone: 100,
            voters: [],
            voterCount: 0,
        })
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(getRecapHighlightsMock).toHaveBeenCalledWith(
            'g-1',
            new Date('2026-10-04T18:00:00.000Z'),
            new Date('2026-10-11T18:00:00.000Z'),
            12,
        )
        const message = send.mock.calls[0][0]
        const text = textOf(message)
        expect(text).toContain('music.recap.djTop')
        expect(text).toContain('music.recap.djChallenge')
        expect(text).toContain('music.recap.milestoneShort')
        expect(message.allowedMentions).toEqual({ parse: [] })
    })

    it('still posts, without DJs, when they cannot be read', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        getRecapHighlightsMock.mockRejectedValueOnce(new Error('db'))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(send).toHaveBeenCalledTimes(2)
        const text = textOf(send.mock.calls[0][0])
        expect(text).not.toContain('music.recap.djTop')
        expect(text).toContain('music.recap.noDjChallenge')
        expect(text).not.toContain('music.recap.milestoneShort')
        expect(warnLogMock).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'recap: highlights unavailable, posting without them',
            }),
        )
    })

    // #2738: the recap is on by default, so every post can turn it off.
    it.each([
        ['text', undefined],
        ['card', ATTACH_PERMS],
    ])('a %s recap carries the play and off buttons', async (_kind, perms) => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text', perms ? { perms } : {})

        await runTick(client)

        // The mix message has one button; the second message, with no open
        // ideas, asks for the top.gg vote and ends with the off switch.
        expect(buttonsOf(send.mock.calls[0][0])).toEqual([
            expect.objectContaining({
                custom_id: 'recap_mix',
                label: 'music.recap.mixButton',
                style: ButtonStyle.Primary,
            }),
        ])
        const buttons = [
            ...buttonsOf(send.mock.calls[0][0]),
            ...buttonsOf(send.mock.calls[1][0]),
        ]
        expect(buttonsOf(send.mock.calls[1][0])).toEqual([
            expect.objectContaining({ label: 'general.links.vote' }),
            expect.objectContaining({
                custom_id: 'recap_off',
                label: 'music.recap.offShort',
                style: ButtonStyle.Secondary,
            }),
        ])
        // The mix is the only coloured button.
        expect(
            buttons.filter((b) => b.style === ButtonStyle.Primary),
        ).toHaveLength(1)
    })

    it('adds the open ideas as vote buttons and a line on the embed', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        loadRecapIdeasMock.mockResolvedValueOnce([
            { id: '111', name: 'Lyrics in the player' },
            { id: '222', name: 'Radio by genre' },
        ])
        const { client, send } = makeClient('text')

        await runTick(client)

        const payload = send.mock.calls[1][0]
        const ideaButtons = buttonsOf(payload).filter(
            (b) =>
                b.custom_id?.startsWith('idea_') || b.custom_id === 'idea_form',
        )
        expect(ideaButtons).toEqual([
            expect.objectContaining({
                custom_id: 'idea_vote:111',
                label: 'Lyrics in the player',
            }),
            expect.objectContaining({
                custom_id: 'idea_vote:222',
                label: 'Radio by genre',
            }),
            expect.objectContaining({
                custom_id: 'idea_form',
                label: 'ideas.form.button',
            }),
        ])
        expect(textOf(payload)).toContain('music.recap.ideasHeader')
        expect(buttonsOf(payload).at(-1)).toEqual(
            expect.objectContaining({ custom_id: 'recap_off' }),
        )
    })

    it('posts only the usual row when there are no open ideas', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text')

        await runTick(client)

        const payload = send.mock.calls[0][0]
        expect(textOf(payload)).not.toContain('music.recap.ideasHeader')
        expect(
            buttonsOf(payload).some((b) => b.custom_id?.startsWith('idea_')),
        ).toBe(false)
    })

    it('retries the second message once, since it holds the off switch', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text')
        send.mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error('discord 500'))
            .mockResolvedValueOnce(undefined)

        await runTick(client)

        expect(send).toHaveBeenCalledTimes(3)
        expect(buttonsOf(send.mock.calls[2][0]).at(-1)).toEqual(
            expect.objectContaining({ custom_id: 'recap_off' }),
        )
    })

    it('claims a quiet week without posting, so it is not re-read hourly', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(4))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(claimRecapWeekMock).toHaveBeenCalledTimes(1)
        expect(send).not.toHaveBeenCalled()
    })

    describe('first week (new guild)', () => {
        it('posts the recap from one play when the bot joined this week', async () => {
            getWeeklyRecapMock.mockResolvedValue({
                ...recap(1),
                topArtists: [{ name: 'Daft Punk', plays: 1 }],
            })
            const { client, send } = makeClient('text', {
                joinedTimestamp: BOUNDARY.getTime() - 3 * 24 * 60 * 60 * 1000,
            })

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(2)
            expect(textOf(send.mock.calls[0][0])).toContain(
                '## music.recap.headline',
            )
            expect(claimRecapComebackMock).not.toHaveBeenCalled()
            // No week before the join to compare with: no "music is back".
            expect(textOf(send.mock.calls[0][0])).not.toContain(
                'music.recap.trendBack',
            )
            expect(getWeeklyRecapMock).toHaveBeenCalledTimes(1)
        })

        it('compares a guild that was here for the whole week before', async () => {
            const window = recapWindow(BOUNDARY)
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const joined = window.from.getTime() - 7 * 24 * 60 * 60 * 1000
            await expect(
                getPreviousRecap('g-1', window, joined),
            ).resolves.toEqual(recap(12))
            await expect(
                getPreviousRecap('g-1', window, joined + 1),
            ).resolves.toBeUndefined()
            await expect(
                getPreviousRecap('g-1', window, null),
            ).resolves.toEqual(recap(12))
            expect(getWeeklyRecapMock).toHaveBeenCalledTimes(2)
        })

        it('keeps the usual minimum for a guild that joined weeks ago', async () => {
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(2))
                .mockResolvedValueOnce(recap(4))
            const { client, send } = makeClient('text', {
                joinedTimestamp: BOUNDARY.getTime() - 30 * 24 * 60 * 60 * 1000,
            })

            await runTick(client)

            expect(send).not.toHaveBeenCalled()
        })

        it('reads the join date against the boundary', () => {
            const day = 24 * 60 * 60 * 1000
            expect(recapMinPlaysFor(BOUNDARY.getTime() - day, BOUNDARY)).toBe(1)
            expect(
                recapMinPlaysFor(BOUNDARY.getTime() - 9 * day, BOUNDARY),
            ).toBe(5)
            expect(
                recapMinPlaysFor(BOUNDARY.getTime() - 8 * day, BOUNDARY),
            ).toBe(1)
            expect(
                recapMinPlaysFor(BOUNDARY.getTime() - 8 * day - 1, BOUNDARY),
            ).toBe(5)
            expect(recapMinPlaysFor(null, BOUNDARY)).toBe(5)
        })

        it('does not treat a join after the boundary as the first week', () => {
            expect(
                recapMinPlaysFor(BOUNDARY.getTime() + 60 * 60 * 1000, BOUNDARY),
            ).toBe(5)
        })
    })

    describe('comeback card', () => {
        const month = {
            ...recap(40),
            topArtists: [{ name: 'Daft Punk', plays: 9 }],
        }
        // First call is the week, second the four weeks before the boundary.
        const quietWeekAfter = (monthRecap: unknown) =>
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(0))
                .mockResolvedValueOnce(monthRecap)

        it('posts one card for a quiet week after an active month', async () => {
            quietWeekAfter(month)
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(getWeeklyRecapMock).toHaveBeenLastCalledWith(
                'g-1',
                new Date('2026-09-13T18:00:00.000Z'),
                BOUNDARY,
                recapIdentity,
            )
            expect(claimRecapComebackMock).toHaveBeenCalledWith(
                'g-1',
                'c-1',
                new Date('2026-09-13T18:20:00.000Z'),
                NOW,
            )
            expect(send).toHaveBeenCalledTimes(1)
            const message = send.mock.calls[0][0]
            expect(message.allowedMentions).toEqual({ parse: [] })
            expect(message.embeds[0].toJSON().title).toBe(
                'music.recap.comebackTitle',
            )
            expect(
                message.components[0]
                    .toJSON()
                    .components.map((c: { custom_id: string }) => c.custom_id),
            ).toEqual(['recap_mix', 'recap_off'])
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        outcomes: { comeback: 1 },
                    }),
                }),
            )
        })

        it('stays silent when the month had no play either', async () => {
            quietWeekAfter(recap(0))
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(claimRecapComebackMock).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('reminds a guild that tried a few songs and went silent', async () => {
            quietWeekAfter({
                ...recap(3),
                topArtists: [{ name: 'Daft Punk', plays: 3 }],
            })
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(claimRecapComebackMock).toHaveBeenCalledTimes(1)
            expect(send).toHaveBeenCalledTimes(1)
            expect(send.mock.calls[0][0].embeds[0].toJSON().title).toBe(
                'music.recap.comebackTitle',
            )
        })

        it('keeps the active-month bar when the week had a few plays', async () => {
            // The guild played this week: a "quiet week" card would not fit.
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(2))
                .mockResolvedValueOnce(recap(4))
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(claimRecapComebackMock).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('still reminds an active month after a week with a few plays', async () => {
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(2))
                .mockResolvedValueOnce(month)
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(1)
        })

        it('stays silent when a card already went out in the window', async () => {
            quietWeekAfter(month)
            claimRecapComebackMock.mockResolvedValue(false)
            const { client, send } = makeClient('text')

            await runTick(client)

            expect(send).not.toHaveBeenCalled()
        })

        it('clears the opt-in when the channel refuses the card', async () => {
            quietWeekAfter(month)
            const { client, send } = makeClient('text')
            send.mockRejectedValue(
                Object.assign(new Error('no'), { code: 50013 }),
            )

            await runTick(client)

            expect(disableRecapMock).toHaveBeenCalledWith('g-1', 'c-1')
            expect(recordActivationEventMock).toHaveBeenCalledWith(
                'g-1',
                'recap_disabled',
                'send_refused',
            )
        })

        it('counts the week as quiet when the card fails for another reason', async () => {
            quietWeekAfter(month)
            const { client, send } = makeClient('text')
            send.mockRejectedValue(new Error('network'))

            await runTick(client)

            expect(disableRecapMock).not.toHaveBeenCalled()
            expect(infoLogMock).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ outcomes: { quiet: 1 } }),
                }),
            )
        })
    })

    it('does not post when the claim fails (/recap changed since listing)', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        claimRecapWeekMock.mockResolvedValue(false)
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(send).not.toHaveBeenCalled()
    })

    it.each([
        ['a deleted channel', makeClient(null)],
        [
            'an unsupported channel type',
            makeClient({ type: ChannelType.GuildCategory }),
        ],
        [
            'Unknown Channel from Discord',
            makeClient('text', { fetchError: { code: 10003 } }),
        ],
        [
            'Missing Access from Discord',
            makeClient('text', { fetchError: { code: 50001 } }),
        ],
        [
            'a missing Embed Links permission',
            makeClient('text', {
                perms: [
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.SendMessages,
                ],
            }),
        ],
    ])('clears that channel on %s without posting', async (_, made) => {
        await runTick(made.client)

        expect(disableRecapMock).toHaveBeenCalledWith('g-1', 'c-1')
        expect(made.send).not.toHaveBeenCalled()
        expect(getWeeklyRecapMock).not.toHaveBeenCalled()
        expect(claimRecapWeekMock).not.toHaveBeenCalled()
    })

    it.each([
        [
            'a Discord 5xx on channel fetch',
            makeClient('text', { fetchError: { code: 0, status: 503 } }),
        ],
        [
            'a network error on channel fetch',
            makeClient('text', { fetchError: new Error('ECONNRESET') }),
        ],
        [
            'the bot member not cached and fetchMe failing',
            makeClient('text', { me: null }),
        ],
    ])('keeps the opt-in on %s, to retry next tick', async (_, made) => {
        await runTick(made.client)

        expect(disableRecapMock).not.toHaveBeenCalled()
        expect(claimRecapWeekMock).not.toHaveBeenCalled()
        expect(made.send).not.toHaveBeenCalled()
    })

    it('falls back to fetchMe when the bot member is not cached', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text', {
            me: null,
            fetchMe: jest.fn().mockResolvedValue({}),
        })

        await runTick(client)

        expect(send).toHaveBeenCalledTimes(2)
    })

    it('a transient send failure hands the week back for the next tick', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text')
        send.mockRejectedValue(new Error('discord down'))

        await runTick(client)

        expect(releaseRecapWeekMock).toHaveBeenCalledWith('g-1', NOW)
        expect(disableRecapMock).not.toHaveBeenCalled()
    })

    it('a send refused for permissions clears that channel, keeping the claim', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        const { client, send } = makeClient('text')
        send.mockRejectedValue({ code: 50013 })

        await runTick(client)

        expect(disableRecapMock).toHaveBeenCalledWith('g-1', 'c-1')
        expect(releaseRecapWeekMock).not.toHaveBeenCalled()
    })

    it('one failing guild does not stop the others', async () => {
        listDueRecapsMock.mockResolvedValue([
            { guildId: 'g-1', channelId: 'c-1' },
            { guildId: 'g-1', channelId: 'c-1' },
        ])
        getWeeklyRecapMock
            .mockRejectedValueOnce(new Error('db'))
            .mockResolvedValueOnce(recap(12))
        const { client, send } = makeClient('text')

        await runTick(client)

        expect(send).toHaveBeenCalledTimes(2)
    })

    it('skips a guild the bot is no longer in, keeping the opt-in', async () => {
        listDueRecapsMock.mockResolvedValue([
            { guildId: 'gone', channelId: 'c-1' },
        ])

        await runTick(makeClient('text').client)

        expect(disableRecapMock).not.toHaveBeenCalled()
        expect(claimRecapWeekMock).not.toHaveBeenCalled()
    })

    // #2860: every skip is a debug line, so prod logs could not tell a
    // Sunday with no opted-in guild from one where every guild was skipped.
    describe('tick summary (#2860)', () => {
        const summaries = () =>
            infoLogMock.mock.calls
                .map(([entry]) => entry)
                .filter((entry) => entry.message === 'recap: tick')

        it('logs a Sunday with nothing due, once per boundary', async () => {
            listDueRecapsMock.mockResolvedValue([])
            const scheduler = new RecapScheduler({ clock: () => NOW })
            ;(scheduler as unknown as { client: unknown }).client =
                makeClient('text').client

            await scheduler.tick()
            await scheduler.tick()

            expect(summaries()).toEqual([
                {
                    message: 'recap: tick',
                    data: {
                        boundary: BOUNDARY.toISOString(),
                        due: 0,
                        outcomes: {},
                    },
                },
            ])
        })

        it('counts how each due guild ended', async () => {
            listDueRecapsMock.mockResolvedValue([
                { guildId: 'g-1', channelId: 'c-1' },
                { guildId: 'g-1', channelId: 'c-1' },
                { guildId: 'gone', channelId: 'c-1' },
            ])
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(12))
                // Last week, for the posted guild's comparison.
                .mockResolvedValueOnce(recap(10))
                .mockResolvedValueOnce(recap(4))
                // The quiet guild's four weeks: quiet too, so no comeback.
                .mockResolvedValueOnce(recap(4))

            await runTick(makeClient('text').client)

            expect(summaries()).toEqual([
                expect.objectContaining({
                    data: expect.objectContaining({
                        due: 3,
                        outcomes: { posted: 1, quiet: 1, not_in_cache: 1 },
                    }),
                }),
            ])
        })
    })

    describe('stored delivery events', () => {
        it('stores a posted weekly recap for the guild', async () => {
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(12))
                .mockResolvedValueOnce(recap(10))

            await runTick(makeClient('text').client)

            expect(recordActivationEventMock).toHaveBeenCalledTimes(1)
            expect(recordActivationEventMock).toHaveBeenCalledWith(
                'g-1',
                'recap_posted',
                'week',
            )
        })

        it('stores a comeback card', async () => {
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(0))
                .mockResolvedValueOnce(recap(40))

            await runTick(makeClient('text').client)

            expect(recordActivationEventMock).toHaveBeenCalledWith(
                'g-1',
                'recap_comeback_posted',
                undefined,
            )
        })

        it('stores nothing when nothing reached the guild', async () => {
            getWeeklyRecapMock
                .mockResolvedValueOnce(recap(0))
                .mockResolvedValueOnce(recap(0))

            await runTick(makeClient('text').client)

            expect(recordActivationEventMock).not.toHaveBeenCalled()
        })

        it('stores an opt-in cleared by an unusable channel', async () => {
            await runTick(
                makeClient('text', {
                    fetchError: Object.assign(new Error('gone'), {
                        code: 10003,
                    }),
                }).client,
            )

            expect(recordActivationEventMock).toHaveBeenCalledWith(
                'g-1',
                'recap_disabled',
                'channel_unusable',
            )
        })
    })

    describe('image card (#2693)', () => {
        const textOnly = (call: any) => {
            expect(call.files).toBeUndefined()
            expect(imagesOf(call)).toEqual([])
            expect(call.allowedMentions).toEqual({ parse: [] })
        }

        it('sends the embed with the JPEG attached and its alt text', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(renderRecapCardMock).toHaveBeenCalledWith(recap(12))
            expect(send).toHaveBeenCalledTimes(2)
            const call = send.mock.calls[0][0]
            expect(call.allowedMentions).toEqual({ parse: [] })
            expect(imagesOf(call)).toEqual(['attachment://recap.jpg'])
            expect(call.files).toHaveLength(1)
            expect(call.files[0].name).toBe('recap.jpg')
            expect(call.files[0].description).toBe('music.recap.cardAlt')
            expect(call.files[0].attachment).toBe(JPEG)
            expect(fallbackLabelsMock).not.toHaveBeenCalled()
            expect(cardPostedIncMock).toHaveBeenCalledTimes(1)
        })

        it.each(['timeout', 'http_error', 'bad_response', 'network'])(
            'falls back to the text embed on render %s and counts it',
            async (reason) => {
                getWeeklyRecapMock.mockResolvedValue(recap(12))
                renderRecapCardMock.mockResolvedValue({ ok: false, reason })
                const { client, send } = makeClient('text', {
                    perms: ATTACH_PERMS,
                })

                await runTick(client)

                expect(send).toHaveBeenCalledTimes(2)
                textOnly(send.mock.calls[0][0])
                expect(fallbackLabelsMock).toHaveBeenCalledWith(reason)
                expect(fallbackIncMock).toHaveBeenCalledTimes(1)
                expect(cardPostedIncMock).not.toHaveBeenCalled()
                expect(warnLogMock).toHaveBeenCalledWith(
                    expect.objectContaining({
                        data: { guildId: 'g-1', reason },
                    }),
                )
                // A render failure is not a send failure.
                expect(releaseRecapWeekMock).not.toHaveBeenCalled()
                expect(disableRecapMock).not.toHaveBeenCalled()
            },
        )

        it.each(['false', '0', ' FALSE '])(
            'RECAP_RENDER_ENABLED=%j posts text only without calling render',
            async (value) => {
                process.env.RECAP_RENDER_ENABLED = value
                getWeeklyRecapMock.mockResolvedValue(recap(12))
                const { client, send } = makeClient('text', {
                    perms: ATTACH_PERMS,
                })

                await runTick(client)

                expect(renderRecapCardMock).not.toHaveBeenCalled()
                textOnly(send.mock.calls[0][0])
                expect(fallbackLabelsMock).toHaveBeenCalledWith('disabled')
                expect(fallbackIncMock).toHaveBeenCalledTimes(1)
                expect(cardPostedIncMock).not.toHaveBeenCalled()
            },
        )

        it('without Attach Files posts text only, keeps the opt-in and skips render', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text') // no AttachFiles

            await runTick(client)

            expect(renderRecapCardMock).not.toHaveBeenCalled()
            expect(send).toHaveBeenCalledTimes(2)
            textOnly(send.mock.calls[0][0])
            expect(fallbackLabelsMock).toHaveBeenCalledWith(
                'no_attach_permission',
            )
            expect(cardPostedIncMock).not.toHaveBeenCalled()
            expect(disableRecapMock).not.toHaveBeenCalled()
            expect(releaseRecapWeekMock).not.toHaveBeenCalled()
        })

        it('a send failure after a good render still follows the release path', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValue(new Error('discord down'))

            await runTick(client)

            expect(releaseRecapWeekMock).toHaveBeenCalledWith('g-1', NOW)
            expect(disableRecapMock).not.toHaveBeenCalled()
            expect(cardPostedIncMock).not.toHaveBeenCalled()
        })

        it('retries as text when Attach Files was revoked mid-send, keeping the opt-in', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValueOnce({ code: 50013 })

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(3)
            expect(send.mock.calls[0][0].files).toHaveLength(1)
            textOnly(send.mock.calls[1][0])
            expect(fallbackLabelsMock).toHaveBeenCalledWith(
                'no_attach_permission',
            )
            expect(fallbackIncMock).toHaveBeenCalledTimes(1)
            expect(cardPostedIncMock).not.toHaveBeenCalled()
            expect(disableRecapMock).not.toHaveBeenCalled()
            expect(releaseRecapWeekMock).not.toHaveBeenCalled()
        })

        it('clears the channel when the text retry is refused too', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValue({ code: 50013 })

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(2)
            expect(disableRecapMock).toHaveBeenCalledWith('g-1', 'c-1')
            expect(releaseRecapWeekMock).not.toHaveBeenCalled()
        })

        it('releases the week when the text retry fails transiently', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValueOnce({ code: 50013 }).mockRejectedValueOnce(
                new Error('discord down'),
            )

            await runTick(client)

            expect(releaseRecapWeekMock).toHaveBeenCalledWith('g-1', NOW)
            expect(disableRecapMock).not.toHaveBeenCalled()
        })

        it('does not retry a card send that failed for another reason', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })
            send.mockRejectedValue(new Error('discord down'))

            await runTick(client)

            expect(send).toHaveBeenCalledTimes(1)
            expect(fallbackLabelsMock).not.toHaveBeenCalled()
        })

        it('renders before claiming, so a crash while rendering leaves the week unclaimed', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            const { client } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(
                renderRecapCardMock.mock.invocationCallOrder[0],
            ).toBeLessThan(claimRecapWeekMock.mock.invocationCallOrder[0])
        })

        it('a crash during render never reaches the claim', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            renderRecapCardMock.mockRejectedValue(new Error('boom'))
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(claimRecapWeekMock).not.toHaveBeenCalled()
            expect(send).not.toHaveBeenCalled()
        })

        it('a lost claim wastes only the render', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(12))
            claimRecapWeekMock.mockResolvedValue(false)
            const { client, send } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(renderRecapCardMock).toHaveBeenCalledTimes(1)
            expect(send).not.toHaveBeenCalled()
        })

        it('does not render for a quiet week', async () => {
            getWeeklyRecapMock.mockResolvedValue(recap(2))
            const { client } = makeClient('text', { perms: ATTACH_PERMS })

            await runTick(client)

            expect(renderRecapCardMock).not.toHaveBeenCalled()
            expect(fallbackLabelsMock).not.toHaveBeenCalled()
        })
    })

    describe('resolveRecapChannel (#3062)', () => {
        function guildFor(channel: unknown, fetchError?: unknown) {
            return {
                members: { me: {} },
                channels: {
                    fetch: fetchError
                        ? jest.fn().mockRejectedValue(fetchError)
                        : jest.fn().mockResolvedValue(channel),
                },
            } as never
        }
        const sendable = (type: ChannelType) => ({
            type,
            id: 'c-1',
            send: jest.fn(),
            permissionsFor: () => new PermissionsBitField(ATTACH_PERMS),
        })

        it('accepts the text chat of a voice channel', async () => {
            const channel = sendable(ChannelType.GuildVoice)

            const result = await resolveRecapChannel(guildFor(channel), 'c-1')

            expect(result).toEqual({ channel, canAttach: true })
        })

        it('reports a channel that does not exist as missing_channel', async () => {
            expect(await resolveRecapChannel(guildFor(null), 'c-1')).toEqual({
                reason: 'missing_channel',
            })
            expect(
                await resolveRecapChannel(
                    guildFor(null, { code: 10003 }),
                    'c-1',
                ),
            ).toEqual({ reason: 'missing_channel' })
        })

        it('reports an existing unsupported channel type with its own reason', async () => {
            const channel = sendable(ChannelType.GuildCategory)

            expect(await resolveRecapChannel(guildFor(channel), 'c-1')).toEqual(
                {
                    reason: 'unsupported_channel_type',
                },
            )
        })
    })
})

describe('RecapScheduler yearly retrospective', () => {
    const DEC_NOW = new Date('2026-12-13T18:20:00.000Z')
    const DEC_BOUNDARY = new Date('2026-12-13T18:00:00.000Z')

    function year(plays: number) {
        return {
            year: 2026,
            guildId: 'g-1',
            from: '2026-11-01T18:00:00.000Z',
            to: '2026-12-13T18:00:00.000Z',
            weeks: 5,
            plays,
            skips: 0,
            autoplayPlays: 0,
            listenedSeconds: 3600,
            topTracks: [{ title: 'Song', author: 'A', plays: 9 }],
            topArtists: [{ name: 'A', plays: 9 }],
            busiestWeek: { to: '2026-11-22T18:00:00.000Z', plays: 40 },
        }
    }

    async function tickAt(now: Date, client: unknown) {
        const scheduler = new RecapScheduler({ clock: () => now })
        ;(scheduler as unknown as { client: unknown }).client = client
        await scheduler.tick()
    }

    beforeEach(() => {
        jest.clearAllMocks()
        listDueRecapsMock.mockResolvedValue([
            { guildId: 'g-1', channelId: 'c-1' },
        ])
        claimRecapWeekMock.mockResolvedValue(true)
        claimRecapYearMock.mockResolvedValue(true)
        disableRecapMock.mockResolvedValue(true)
        archiveRecapWeeksMock.mockResolvedValue({ written: 0, failed: 0 })
        renderRecapCardMock.mockResolvedValue({ ok: true, jpeg: JPEG })
        getWeeklyRecapMock.mockResolvedValue(recap(12))
        getYearRecapMock.mockResolvedValue(year(120))
    })

    it('posts the year instead of the week on a December Sunday', async () => {
        const { client, send } = makeClient('text')

        await tickAt(DEC_NOW, client)

        const week = getWeeklyRecapMock.mock.results[0].value
        expect(getYearRecapMock).toHaveBeenCalledWith(
            'g-1',
            2026,
            DEC_BOUNDARY,
            recapIdentity,
            [await week],
        )
        expect(claimRecapYearMock).toHaveBeenCalledWith('g-1', 'c-1', 2026)
        expect(send).toHaveBeenCalledTimes(1)
        const message = send.mock.calls[0][0]
        expect(message.allowedMentions).toEqual({ parse: [] })
        expect(message.embeds[0].toJSON().title).toContain(
            'music.recap.yearTitle',
        )
        expect(message.files).toEqual([])
        expect(infoLogMock).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'recap: year posted' }),
        )
    })

    it('outside December only the weekly recap goes out', async () => {
        const { client, send } = makeClient('text')

        await tickAt(NOW, client)

        expect(getYearRecapMock).not.toHaveBeenCalled()
        expect(send).toHaveBeenCalledTimes(2)
    })

    it('falls back to the weekly recap when the year is too quiet', async () => {
        getYearRecapMock.mockResolvedValue(year(10))
        const { client, send } = makeClient('text')

        await tickAt(DEC_NOW, client)

        expect(claimRecapYearMock).not.toHaveBeenCalled()
        expect(send).toHaveBeenCalledTimes(2)
        expect(textOf(send.mock.calls[0][0])).toContain('music.recap.headline')
    })

    it('falls back to the weekly recap once the year was posted', async () => {
        claimRecapYearMock.mockResolvedValue(false)
        const { client, send } = makeClient('text')

        await tickAt(DEC_NOW, client)

        expect(send).toHaveBeenCalledTimes(2)
        expect(textOf(send.mock.calls[0][0])).toContain('music.recap.headline')
    })

    it('posts the year even on a quiet week', async () => {
        getWeeklyRecapMock.mockResolvedValue(recap(1))
        const { client, send } = makeClient('text')

        await tickAt(DEC_NOW, client)

        expect(send).toHaveBeenCalledTimes(1)
        expect(send.mock.calls[0][0].embeds[0].toJSON().title).toContain(
            'music.recap.yearTitle',
        )
        expect(claimRecapComebackMock).not.toHaveBeenCalled()
    })

    it('hands the year and the week back after a transient failure', async () => {
        const { client, send } = makeClient('text')
        send.mockRejectedValue(Object.assign(new Error('5xx'), { code: 500 }))

        await tickAt(DEC_NOW, client)

        expect(releaseRecapYearMock).toHaveBeenCalledWith('g-1', 2026)
        expect(releaseRecapWeekMock).toHaveBeenCalledWith('g-1', DEC_NOW)
        expect(disableRecapMock).not.toHaveBeenCalled()
    })

    it('clears the opt-in when Discord refuses the channel', async () => {
        const { client, send } = makeClient('text')
        send.mockRejectedValue(
            Object.assign(new Error('gone'), { code: 50001 }),
        )

        await tickAt(DEC_NOW, client)

        expect(disableRecapMock).toHaveBeenCalledWith('g-1', 'c-1')
        expect(releaseRecapYearMock).not.toHaveBeenCalled()
    })
})

describe('rewriting a recap posted in the old layout', () => {
    const OLD_BOUNDARY = new Date('2026-12-06T18:00:00.000Z')

    function oldMessage(overrides: Record<string, unknown> = {}) {
        return {
            id: 'm-1',
            author: { id: 'bot-1' },
            createdTimestamp: OLD_BOUNDARY.getTime() + 60 * 60 * 1000,
            flags: new MessageFlagsBitField(0),
            embeds: [{ title: 'old' }],
            components: [{ components: [{ customId: 'recap_mix' }] }],
            edit: jest.fn().mockResolvedValue(undefined),
            ...overrides,
        }
    }

    function setup(messages: unknown[]) {
        const { client, send } = makeClient('text', {
            me: {},
        })
        const channel = {
            type: ChannelType.GuildText,
            id: 'c-1',
            send,
            permissionsFor: () => new PermissionsBitField(ATTACH_PERMS),
            messages: {
                fetch: jest
                    .fn()
                    .mockResolvedValue(
                        new Map(
                            (messages as Array<{ id: string }>).map((m) => [
                                m.id,
                                m,
                            ]),
                        ),
                    ),
            },
        }
        const guild = client.guilds.cache.get('g-1') as any
        guild.channels.fetch = jest.fn().mockResolvedValue(channel)
        guild.name = 'G'
        ;(client as any).user = { id: 'bot-1' }
        const scheduler = new RecapScheduler({ clock: () => NOW })
        ;(scheduler as unknown as { client: unknown }).client = client
        return { scheduler, send }
    }

    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.RECAP_RENDER_ENABLED
        renderRecapCardMock.mockResolvedValue({ ok: true, jpeg: JPEG })
        getWeeklyRecapMock.mockResolvedValue(recap(40))
        getRecapHighlightsMock.mockResolvedValue(undefined)
    })

    it('edits the old embed into the new layout, then sends the second message', async () => {
        const old = oldMessage()
        const { scheduler, send } = setup([old])

        await expect(
            scheduler.rebuildPosted('g-1', 'c-1', OLD_BOUNDARY),
        ).resolves.toBe('refreshed')

        const edit = old.edit.mock.calls[0][0]
        expect(edit.flags).toBe(MessageFlags.IsComponentsV2)
        expect(edit).toMatchObject({ content: '', embeds: [], attachments: [] })
        expect(edit.files).toHaveLength(1)
        expect(textOf(edit)).toContain('## music.recap.headline')
        expect(imagesOf(edit)).toEqual(['attachment://recap.jpg'])
        expect(send).toHaveBeenCalledTimes(1)
        expect(buttonsOf(send.mock.calls[0][0]).at(-1)).toEqual(
            expect.objectContaining({ custom_id: 'recap_off' }),
        )
    })

    it('leaves recaps already in the new layout and other messages alone', async () => {
        const { scheduler, send } = setup([
            oldMessage({
                flags: new MessageFlagsBitField(MessageFlags.IsComponentsV2),
            }),
            oldMessage({ id: 'm-2', author: { id: 'someone' } }),
            oldMessage({
                id: 'm-3',
                createdTimestamp: OLD_BOUNDARY.getTime() - 1,
            }),
            oldMessage({ id: 'm-4', components: [] }),
        ])

        await expect(
            scheduler.rebuildPosted('g-1', 'c-1', OLD_BOUNDARY),
        ).resolves.toBe('not_found')
        expect(send).not.toHaveBeenCalled()
    })

    it('falls back to the text version when the card is refused', async () => {
        const old = oldMessage()
        old.edit
            .mockRejectedValueOnce(
                Object.assign(new Error('no'), { code: 50013 }),
            )
            .mockResolvedValueOnce(undefined)
        const { scheduler, send } = setup([old])

        await expect(
            scheduler.rebuildPosted('g-1', 'c-1', OLD_BOUNDARY),
        ).resolves.toBe('refreshed')
        expect(old.edit.mock.calls[1][0].files).toEqual([])
        expect(imagesOf(old.edit.mock.calls[1][0])).toEqual([])
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('runs the rewrite pass on the tick', async () => {
        listDueRecapsMock.mockResolvedValue([])
        archiveRecapWeeksMock.mockResolvedValue({ written: 0, failed: 0 })
        const { client } = makeClient('text')
        await runTick(client)
        expect(refreshOldLayoutMock).toHaveBeenCalledWith(
            BOUNDARY,
            NOW,
            expect.any(Function),
        )
    })
})
