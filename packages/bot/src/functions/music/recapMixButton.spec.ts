import { partial } from '../../../tests/utils/partial.js'
import { ButtonStyle, MessageFlags } from 'discord.js'
import type { TFunction } from 'i18next'
import type { ButtonInteraction } from 'discord.js'

type AnyFn = (...args: any[]) => any

const getWeeklyRecapMock = jest.fn()
const getYearRecapMock = jest.fn()
const searchMock = jest.fn()
const playMock = jest.fn()
const addTrackMock = jest.fn()
const recapMixPlayedTotalIncMock = jest.fn()
const errorLogMock = jest.fn()
const resolveGuildQueueMock = jest.fn()
const getGuildSettingsMock = jest.fn()
const recordActivationEventMock = jest.fn()
const stepIncMock = jest.fn()
const stepLabelsMock = jest.fn(() => ({ inc: stepIncMock }))
const armMixMock = jest.fn()
const cancelArmedMixMock = jest.fn()
const hasArmedMixMock = jest.fn()
const takeArmedMixMock = jest.fn()
const hasPendingPlayInGuildMock = jest.fn()

jest.mock('@lucky/shared/services', () => ({
    getWeeklyRecap: (...a: unknown[]) => getWeeklyRecapMock(...a),
    getYearRecap: (...a: unknown[]) => getYearRecapMock(...a),
    recordActivationEvent: (...a: unknown[]) => recordActivationEventMock(...a),
    guildSettingsService: {
        getGuildSettings: (...a: unknown[]) => getGuildSettingsMock(...a),
    },
}))
jest.mock('@lucky/shared/config', () => ({
    ENVIRONMENT_CONFIG: { PLAYER: { CONNECTION_TIMEOUT: 5000 } },
}))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: (...a: unknown[]) => errorLogMock(...a),
    infoLog: jest.fn(),
}))
jest.mock('../../services/recap/armedMix', () => ({
    armMix: (...a: unknown[]) => armMixMock(...a),
    cancelArmedMix: (...a: unknown[]) => cancelArmedMixMock(...a),
    hasArmedMix: (...a: unknown[]) => hasArmedMixMock(...a),
    takeArmedMix: (...a: unknown[]) => takeArmedMixMock(...a),
}))
jest.mock('../../services/onboarding/playOnVoiceJoin', () => ({
    hasPendingPlayInGuild: (...a: unknown[]) => hasPendingPlayInGuildMock(...a),
}))
jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction:
        async () => (key: string, opts?: Record<string, unknown>) =>
            opts ? `${key}:${JSON.stringify(opts)}` : key,
}))
jest.mock('../../services/recap/recapWindow', () => ({
    latestRecapBoundary: () => new Date('2026-10-19T18:00:00Z'),
    recapWindow: (b: Date) => ({
        from: new Date(b.getTime() - 7 * 24 * 60 * 60 * 1000),
        to: b,
    }),
    monthWindow: (b: Date) => ({
        from: new Date(b.getTime() - 28 * 24 * 60 * 60 * 1000),
        to: b,
    }),
}))
jest.mock('../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: (...a: unknown[]) => resolveGuildQueueMock(...a),
}))
jest.mock('../../utils/monitoring/prometheus', () => ({
    recapMixPlayedTotal: { inc: recapMixPlayedTotalIncMock },
    recapMixArmedTotal: { labels: stepLabelsMock },
}))

import {
    buildRecapMixButton,
    handleArmedMixVoiceJoin,
    handleRecapMixButton,
    handleRecapMixCancelButton,
    mixYear,
    RECAP_MIX_BUTTON_ID,
    RECAP_MIX_CANCEL_BUTTON_ID,
} from './recapMixButton'
import type { CustomClient } from '../../types'
import { recapIdentity } from '@lucky/shared/services/render/recapIdentity'

const TOP_TRACKS = [
    { title: 'Track A', author: 'Artist 1', plays: 10 },
    { title: 'Track B', author: 'Artist 2', plays: 8 },
]

const TRACK_A = { requestedBy: undefined, title: 'Track A' }
const TRACK_B = { requestedBy: undefined, title: 'Track B' }

const hit = (track: object) => ({ hasTracks: () => true, tracks: [track] })
const miss = { hasTracks: () => false, tracks: [] }

function makeInteraction(inVoice = true) {
    const playerMock = { search: searchMock, play: playMock }
    return {
        customId: RECAP_MIX_BUTTON_ID,
        guildId: 'g-1',
        channelId: 'text-1',
        user: { id: 'u-1' },
        channel: {},
        client: { player: playerMock },
        member: {
            voice: {
                channel: inVoice
                    ? {
                          id: 'vc-1',
                          members: new Map([
                              ['u-1', { id: 'u-1', user: { bot: false } }],
                              ['u-2', { id: 'u-2', user: { bot: false } }],
                              ['bot-1', { id: 'bot-1', user: { bot: true } }],
                          ]),
                      }
                    : null,
            },
        },
        deferUpdate: jest.fn().mockResolvedValue(undefined),
        followUp: jest.fn().mockResolvedValue(undefined),
    }
}

const ephemeral = (content: string) => ({
    content,
    flags: MessageFlags.Ephemeral,
})

describe('buildRecapMixButton (#2739)', () => {
    it('builds the primary play button with the recap_mix id', () => {
        const t = ((key: string) => key) as unknown as TFunction
        expect(buildRecapMixButton(t).toJSON()).toEqual(
            expect.objectContaining({
                custom_id: 'recap_mix',
                label: 'music.recap.mixButton',
                style: ButtonStyle.Primary,
                emoji: expect.objectContaining({ name: '▶️' }),
            }),
        )
    })
})

describe('handleRecapMixButton (#2739)', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getWeeklyRecapMock.mockResolvedValue({ topTracks: TOP_TRACKS })
        searchMock.mockImplementation(async (query: string) =>
            hit(query.startsWith('Track A') ? TRACK_A : TRACK_B),
        )
        playMock.mockResolvedValue(undefined)
        getGuildSettingsMock.mockResolvedValue({ stayConnected: false })
        resolveGuildQueueMock.mockReturnValue({
            queue: { addTrack: addTrackMock },
        })
        recordActivationEventMock.mockResolvedValue(true)
        armMixMock.mockResolvedValue(Date.UTC(2026, 11, 22, 18))
        cancelArmedMixMock.mockResolvedValue(false)
    })

    it.each([
        [false, true],
        [true, false],
    ])(
        'passes leave options for 24/7 mode %s',
        async (stayConnected, leaves) => {
            getGuildSettingsMock.mockResolvedValue({ stayConnected })
            const interaction = makeInteraction()
            await handleRecapMixButton(
                interaction as unknown as ButtonInteraction,
            )
            expect(playMock.mock.calls[0][2].nodeOptions).toMatchObject({
                leaveOnEmpty: leaves,
                leaveOnEnd: leaves,
            })
        },
    )

    it('defers the update before doing any async work', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(
            interaction.deferUpdate.mock.invocationCallOrder[0],
        ).toBeLessThan(getWeeklyRecapMock.mock.invocationCallOrder[0])
    })

    it('arms the mix for 48 h when the member is outside voice', async () => {
        const interaction = makeInteraction(false)
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(armMixMock).toHaveBeenCalledWith('g-1', 'u-1', {
            scope: 'week',
            channelId: 'text-1',
        })
        const until = Math.floor(Date.UTC(2026, 11, 22, 18) / 1000)
        const sent = interaction.followUp.mock.calls[0][0]
        expect(sent.content).toBe(
            `music.recap.mixArmed:${JSON.stringify({ until: `<t:${until}:f>` })}`,
        )
        expect(sent.flags).toBe(MessageFlags.Ephemeral)
        expect(sent.components[0].toJSON().components[0]).toMatchObject({
            custom_id: RECAP_MIX_CANCEL_BUTTON_ID,
            label: 'music.recap.mixArmCancel',
        })
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'armed',
        )
        expect(stepLabelsMock).toHaveBeenCalledWith('armed')
        expect(playMock).not.toHaveBeenCalled()
    })

    it('stores every click for the guild, apart from what happens next', async () => {
        const interaction = makeInteraction()
        recordActivationEventMock.mockClear()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(recordActivationEventMock.mock.calls[0]).toEqual([
            'g-1',
            'recap_mix',
            'clicked',
        ])
        expect(stepLabelsMock).toHaveBeenCalledWith('clicked')
    })

    it('stores the click even when the mix finds nothing to play', async () => {
        getWeeklyRecapMock.mockResolvedValue({ topTracks: [] })
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'clicked',
        )
        expect(recordActivationEventMock).not.toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'played',
        )
    })

    it('stores a year mix click with its own reason', async () => {
        const interaction = makeInteraction(false)
        await handleRecapMixButton(
            interaction as unknown as ButtonInteraction,
            'year',
        )
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'clicked_year',
        )
    })

    it('arms the year mix with its own scope', async () => {
        const interaction = makeInteraction(false)
        await handleRecapMixButton(
            interaction as unknown as ButtonInteraction,
            'year',
        )
        expect(armMixMock).toHaveBeenCalledWith(
            'g-1',
            'u-1',
            expect.objectContaining({ scope: 'year' }),
        )
    })

    it('drops an earlier arm and counts the play when the click starts it', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(cancelArmedMixMock).toHaveBeenCalledWith('g-1', 'u-1')
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'played',
        )
    })

    it('replies with no-tracks when recap has no top tracks', async () => {
        getWeeklyRecapMock.mockResolvedValue({ topTracks: [] })
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.mixNoTracks'),
        )
        // The week was empty, so the last four weeks were tried too.
        expect(getWeeklyRecapMock).toHaveBeenCalledTimes(2)
    })

    it('falls back to the last four weeks when the week is empty', async () => {
        const month = await getWeeklyRecapMock()
        getWeeklyRecapMock.mockClear()
        getWeeklyRecapMock
            .mockResolvedValueOnce({ topTracks: [] })
            .mockResolvedValueOnce(month)
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(getWeeklyRecapMock).toHaveBeenCalledTimes(2)
        expect(playMock).toHaveBeenCalledTimes(1)
    })

    it('reads the recap with the bot identity so uploads add up', async () => {
        getWeeklyRecapMock.mockResolvedValue({ topTracks: [] })
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        for (const call of getWeeklyRecapMock.mock.calls) {
            expect(call[3]).toBe(recapIdentity)
        }
    })

    it('plays the first found track and queues the rest', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(searchMock).toHaveBeenCalledWith(
            'Track A Artist 1',
            expect.anything(),
        )
        expect(searchMock).toHaveBeenCalledWith(
            'Track B Artist 2',
            expect.anything(),
        )
        expect(playMock).toHaveBeenCalledTimes(1)
        expect(playMock.mock.calls[0][1]).toBe(TRACK_A)
        expect(addTrackMock).toHaveBeenCalledTimes(1)
        expect(addTrackMock).toHaveBeenCalledWith(TRACK_B)
    })

    it('passes non-bot voice members as vcMemberIds for autoplay', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(
            playMock.mock.calls[0][2].nodeOptions.metadata.vcMemberIds,
        ).toEqual(['u-1', 'u-2'])
    })

    it('reports only the playing track when the queue cannot be resolved', async () => {
        resolveGuildQueueMock.mockReturnValue({ queue: undefined })
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(errorLogMock).toHaveBeenCalled()
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral(`music.recap.mixQueued:${JSON.stringify({ count: 1 })}`),
        )
    })

    it('replies with no-tracks and does not play when every search misses', async () => {
        searchMock.mockResolvedValue(miss)
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.mixNoTracks'),
        )
        expect(playMock).not.toHaveBeenCalled()
        expect(recapMixPlayedTotalIncMock).not.toHaveBeenCalled()
    })

    it('increments the prometheus counter on success', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(recapMixPlayedTotalIncMock).toHaveBeenCalledTimes(1)
    })

    it('replies with mixQueued containing track count on success', async () => {
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral(`music.recap.mixQueued:${JSON.stringify({ count: 2 })}`),
        )
    })

    it('replies with mixFailed when player.play throws', async () => {
        playMock.mockRejectedValue(new Error('connection failed'))
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(interaction.followUp).toHaveBeenCalledWith(
            ephemeral('music.recap.mixFailed'),
        )
        expect(recapMixPlayedTotalIncMock).not.toHaveBeenCalled()
    })

    it('finds the songs on YouTube when the Spotify search throws', async () => {
        // Spotify 429: AUTO throws for every song, the YouTube arm finds them.
        searchMock.mockReset()
        searchMock.mockImplementation(
            async (query: string, opts: { searchEngine?: string }) => {
                if (!opts?.searchEngine) throw new Error('Spotify 429')
                return hit(query.startsWith('Track A') ? TRACK_A : TRACK_B)
            },
        )
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        expect(playMock).toHaveBeenCalledTimes(1)
        expect(playMock.mock.calls[0][1]).toBe(TRACK_A)
        expect(addTrackMock).toHaveBeenCalledWith(TRACK_B)
    })

    it('skips tracks where search returns no results', async () => {
        searchMock.mockReset()
        searchMock
            .mockResolvedValueOnce(miss)
            .mockResolvedValueOnce(hit(TRACK_B))
        const interaction = makeInteraction()
        await handleRecapMixButton(interaction as unknown as ButtonInteraction)
        // Only the second track resolved: play called once, nothing queued
        expect(playMock).toHaveBeenCalledTimes(1)
        expect(addTrackMock).not.toHaveBeenCalled()
    })
})

describe('year mix', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        getWeeklyRecapMock.mockResolvedValue({ topTracks: [], to: 'now' })
        getYearRecapMock.mockResolvedValue({ topTracks: TOP_TRACKS })
        searchMock.mockImplementation(async (query: string) =>
            hit(query.startsWith('Track A') ? TRACK_A : TRACK_B),
        )
        playMock.mockResolvedValue(undefined)
        resolveGuildQueueMock.mockReturnValue({
            queue: { addTrack: addTrackMock },
        })
        getGuildSettingsMock.mockResolvedValue(null)
    })

    it('counts January clicks toward the year before', () => {
        expect(mixYear(new Date('2027-01-10T00:00:00Z'))).toBe(2026)
        expect(mixYear(new Date('2026-12-10T00:00:00Z'))).toBe(2026)
    })

    it("queues the year's top tracks, with the week in progress", async () => {
        const interaction = makeInteraction()

        await handleRecapMixButton(
            interaction as unknown as ButtonInteraction,
            'year',
        )

        const [guildId, year, until, identity, extra] =
            getYearRecapMock.mock.calls[0]
        expect([guildId, identity]).toEqual(['g-1', recapIdentity])
        expect(year).toBe(mixYear(new Date()))
        expect(until).toEqual(new Date(Date.UTC(year + 1, 0, 1)))
        expect(extra).toEqual([{ topTracks: [], to: 'now' }])
        expect(playMock).toHaveBeenCalledTimes(1)
        expect(addTrackMock).toHaveBeenCalledWith(TRACK_B)
    })
})

describe('cancel on the armed-mix note', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        recordActivationEventMock.mockResolvedValue(true)
    })

    function cancelInteraction() {
        return {
            customId: RECAP_MIX_CANCEL_BUTTON_ID,
            guildId: 'g-1',
            user: { id: 'u-1' },
            update: jest.fn().mockResolvedValue(undefined),
        }
    }

    it('disarms the mix and swaps the note for the cancelled text', async () => {
        cancelArmedMixMock.mockResolvedValue(true)
        const interaction = cancelInteraction()
        await handleRecapMixCancelButton(
            interaction as unknown as ButtonInteraction,
        )
        expect(cancelArmedMixMock).toHaveBeenCalledWith('g-1', 'u-1')
        expect(interaction.update).toHaveBeenCalledWith({
            content: 'music.recap.mixArmCancelled',
            components: [],
        })
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'cancelled',
        )
    })

    it('does not count a cancel when nothing was armed', async () => {
        cancelArmedMixMock.mockResolvedValue(false)
        const interaction = cancelInteraction()
        await handleRecapMixCancelButton(
            interaction as unknown as ButtonInteraction,
        )
        expect(interaction.update).toHaveBeenCalled()
        expect(recordActivationEventMock).not.toHaveBeenCalled()
    })
})

describe('armed mix on voice join', () => {
    const voiceChannel = {
        id: 'vc-1',
        members: new Map([['u-1', { id: 'u-1', user: { bot: false } }]]),
    }
    const textChannel = { id: 'text-1', isTextBased: () => true }

    function joinState(overrides: Record<string, unknown> = {}) {
        return {
            id: 'u-1',
            channelId: 'vc-1',
            channel: voiceChannel,
            member: { user: { id: 'u-1', bot: false } },
            guild: {
                id: 'g-1',
                members: { me: { voice: { channelId: null } } },
                channels: { cache: new Map([['text-1', textChannel]]) },
            },
            ...overrides,
        }
    }

    const client = {
        player: { search: searchMock, play: playMock },
    } as unknown as CustomClient

    const join = (state = joinState(), oldChannelId: string | null = null) =>
        handleArmedMixVoiceJoin(
            client,
            { channelId: oldChannelId },
            partial(state),
        )

    beforeEach(() => {
        jest.clearAllMocks()
        getWeeklyRecapMock.mockResolvedValue({ topTracks: TOP_TRACKS })
        searchMock.mockImplementation(async (query: string) =>
            hit(query.startsWith('Track A') ? TRACK_A : TRACK_B),
        )
        playMock.mockResolvedValue(undefined)
        getGuildSettingsMock.mockResolvedValue({ stayConnected: false })
        recordActivationEventMock.mockResolvedValue(true)
        hasArmedMixMock.mockResolvedValue(true)
        hasPendingPlayInGuildMock.mockReturnValue(false)
        takeArmedMixMock.mockResolvedValue({
            scope: 'week',
            channelId: 'text-1',
            armedAt: 0,
        })
        // No queue before the play, the queue the play made after it.
        resolveGuildQueueMock
            .mockReturnValueOnce({ queue: null })
            .mockReturnValue({ queue: { addTrack: addTrackMock } })
    })

    it('starts the mix in the joined channel, panel in the recap channel', async () => {
        await expect(join()).resolves.toBe(true)
        expect(takeArmedMixMock).toHaveBeenCalledWith('g-1', 'u-1')
        expect(playMock).toHaveBeenCalledWith(
            voiceChannel,
            TRACK_A,
            expect.objectContaining({
                nodeOptions: expect.objectContaining({
                    metadata: expect.objectContaining({ channel: textChannel }),
                }),
            }),
        )
        expect(addTrackMock).toHaveBeenCalledWith(TRACK_B)
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'armed_played',
        )
        expect(recapMixPlayedTotalIncMock).toHaveBeenCalledTimes(1)
    })

    it('ignores a move between channels', async () => {
        await expect(join(joinState(), 'vc-0')).resolves.toBe(false)
        expect(hasArmedMixMock).not.toHaveBeenCalled()
    })

    it('ignores bots', async () => {
        await expect(
            join(joinState({ member: { user: { id: 'b', bot: true } } })),
        ).resolves.toBe(false)
        expect(hasArmedMixMock).not.toHaveBeenCalled()
    })

    it('does nothing when the member armed nothing', async () => {
        hasArmedMixMock.mockResolvedValue(false)
        await expect(join()).resolves.toBe(false)
        expect(takeArmedMixMock).not.toHaveBeenCalled()
    })

    it('keeps the mix armed while Lucky already plays in the server', async () => {
        resolveGuildQueueMock.mockReset().mockReturnValue({
            queue: { deleted: false, currentTrack: {}, isEmpty: () => false },
        })
        await expect(join()).resolves.toBe(false)
        expect(takeArmedMixMock).not.toHaveBeenCalled()
        expect(playMock).not.toHaveBeenCalled()
    })

    it('keeps the mix armed while the bot sits in a voice channel', async () => {
        const state = joinState()
        ;(state.guild as { members: unknown }).members = {
            me: { voice: { channelId: 'vc-9' } },
        }
        await expect(join(state)).resolves.toBe(false)
        expect(takeArmedMixMock).not.toHaveBeenCalled()
    })

    it('lets a refused /play waiting for the same join go first', async () => {
        hasPendingPlayInGuildMock.mockReturnValue(true)
        await expect(join()).resolves.toBe(false)
        expect(takeArmedMixMock).not.toHaveBeenCalled()
    })

    it('does nothing when another process claimed the mix first', async () => {
        takeArmedMixMock.mockResolvedValue(null)
        await expect(join()).resolves.toBe(false)
        expect(playMock).not.toHaveBeenCalled()
    })

    it('puts the mix back, with its original arm time, when the play fails', async () => {
        const mix = { scope: 'week', channelId: 'text-1', armedAt: 123 }
        takeArmedMixMock.mockResolvedValue(mix)
        playMock.mockRejectedValue(new Error('connection failed'))
        await expect(join()).resolves.toBe(false)
        expect(armMixMock).toHaveBeenCalledWith('g-1', 'u-1', mix)
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'armed_failed',
        )
    })

    it('starts one mix when two armed members join in the same tick', async () => {
        let release: () => void = () => {}
        getWeeklyRecapMock.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    release = () => resolve({ topTracks: TOP_TRACKS })
                }),
        )
        const first = join()
        await new Promise((r) => setImmediate(r))
        const second = join(
            joinState({
                id: 'u-2',
                member: { user: { id: 'u-2', bot: false } },
            }),
        )
        await expect(second).resolves.toBe(false)
        release()
        await expect(first).resolves.toBe(true)
        expect(takeArmedMixMock).toHaveBeenCalledTimes(1)
        expect(playMock).toHaveBeenCalledTimes(1)
    })

    it('counts a join that found no songs', async () => {
        getWeeklyRecapMock.mockResolvedValue({ topTracks: [] })
        await expect(join()).resolves.toBe(false)
        expect(armMixMock).toHaveBeenCalled()
        expect(recordActivationEventMock).toHaveBeenCalledWith(
            'g-1',
            'recap_mix',
            'armed_no_tracks',
        )
    })

    it('falls back to the voice channel chat when the recap channel is gone', async () => {
        takeArmedMixMock.mockResolvedValue({
            scope: 'week',
            channelId: 'deleted',
            armedAt: 0,
        })
        await join()
        expect(playMock.mock.calls[0][2].nodeOptions.metadata.channel).toBe(
            voiceChannel,
        )
    })
})
