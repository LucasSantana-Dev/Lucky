import type { ChatInputCommandInteraction } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import type { TFunction } from 'i18next'
import type { CustomClient } from '../../../../types'

const pickMock = jest.fn()
const queueTracksMock = jest.fn()
const playMixMock = jest.fn()
const replenishMock = jest.fn()
const reserveMock = jest.fn()
const markMock = jest.fn()
const resolveQueueMock = jest.fn()
const moveToTopMock = jest.fn()
const deezerArtistsMock = jest.fn()
const setSuppressedMock = jest.fn()

jest.mock('discord-player', () => ({
    QueueRepeatMode: { OFF: 0, AUTOPLAY: 3 },
}))
jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))
jest.mock('@lucky/shared/utils/deezer/deezerCatalog', () => ({
    searchDeezerArtists: (...a: unknown[]) => deezerArtistsMock(...a),
}))
jest.mock('../../../../handlers/player/autoplayToggle', () => ({
    autoplayWantsTracks: () => true,
    turnAutoplayOff: jest.fn(),
    turnAutoplayOn: jest.fn(),
}))
jest.mock('../../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: async () => (key: string) => key,
}))
jest.mock('../../../../services/musicManagement/queueResolver', () => ({
    resolveGuildQueue: () => resolveQueueMock(),
}))
jest.mock(
    '../../../../services/musicManagement/replenishSuppressionStore',
    () => ({
        setReplenishSuppressed: (...a: unknown[]) => setSuppressedMock(...a),
    }),
)
jest.mock(
    '../../../../services/musicRecommendation/autoplay/focusRefill',
    () => ({
        focusBasis: () => ({ source: 'taste-artist', signals: [] }),
        pickFocusTracks: (...a: unknown[]) => pickMock(...a),
        queueFocusTracks: (...a: unknown[]) => queueTracksMock(...a),
    }),
)
jest.mock(
    '../../../../services/musicRecommendation/autoplay/queueMarkers',
    () => ({
        markAndRecordAutoplayTrack: (...a: unknown[]) => markMock(...a),
    }),
)
jest.mock(
    '../../../../services/musicRecommendation/autoplay/replenisher',
    () => ({ replenishQueue: (...a: unknown[]) => replenishMock(...a) }),
)
jest.mock('../../../../utils/music/historyTracks', () => ({
    getAllHistoryTracks: () => [],
}))
jest.mock('../../recapMixButton', () => ({
    playMix: (...a: unknown[]) => playMixMock(...a),
}))
jest.mock('./handlers/collaborativeLimit', () => ({
    reserveCollaborativeRequest: (...a: unknown[]) => reserveMock(...a),
}))
jest.mock('./handlers/postPlayBackgroundOps', () => ({
    runPostPlayBackgroundOps: async () => undefined,
}))
jest.mock('./queryUtils', () => ({
    moveTrackToTop: (...a: unknown[]) => moveToTopMock(...a),
}))

jest.mock('../../../../utils/command/commandValidations', () => ({
    requireVoiceChannel: async () => true,
    requireDJRoleInGuild: async () => true,
}))
jest.mock('./handlers/playHandler', () => ({}))
jest.mock('./serverPlaylistPlay', () => ({
    SERVER_PLAYLIST_QUERY: 'server-playlist',
}))
jest.mock('../../../../services/onboarding/playOnVoiceJoin', () => ({}))

import playCommand from './index'
import { takeCommandOutcome } from '../../../../utils/monitoring/commandOutcome'
import { getSessionFocus } from '../../../../services/musicRecommendation/autoplay/sessionFocus'
import {
    djChoice,
    parsePlayMode,
    playMode,
    playModeChoices,
    withModeChoices,
} from './playModes'

const t = ((key: string, vars?: { name?: string }) =>
    vars?.name ? `${key}:${vars.name}` : key) as unknown as TFunction
const values = (choices: { value: string }[] | null) =>
    choices?.map((c) => c.value)

describe('parsePlayMode', () => {
    it.each([
        ['dj', { kind: 'dj' }],
        [' DJ ', { kind: 'dj' }],
        ['lucky:dj', { kind: 'dj' }],
        ['artist Queen', { kind: 'artist', name: 'Queen' }],
        ['artista: Os Mutantes', { kind: 'artist', name: 'Os Mutantes' }],
        ['lucky:artist:A - B', { kind: 'artist', name: 'A - B' }],
        ['genre Rock', { kind: 'genre', name: 'rock' }],
        ['gênero sertanejo', { kind: 'genre', name: 'sertanejo' }],
        ['ge\u0302nero samba', { kind: 'genre', name: 'samba' }],
    ])('reads %j as a mode', (query, focus) => {
        expect(parsePlayMode(query)).toEqual(focus)
    })

    it.each([
        [null],
        [''],
        ['dj khaled'],
        ['artist'],
        ['artistic vision'],
        ['Artist Vs Poet - Runaway'],
        ['https://open.spotify.com/artist/abc'],
        ['lucky:server-playlist'],
    ])('leaves %j to the normal search', (query) => {
        expect(parsePlayMode(query)).toBeNull()
    })
})

describe('suggestions', () => {
    beforeEach(() => jest.resetAllMocks())

    it('send values the command reads back as the same mode', async () => {
        deezerArtistsMock.mockResolvedValue([{ name: 'Queen' }])

        const artist = await playModeChoices('artist quee', t)
        const genre = await playModeChoices('genero roc', t)

        expect(parsePlayMode(values(artist)?.[0] ?? null)).toEqual({
            kind: 'artist',
            name: 'Queen',
        })
        expect(values(genre)).toEqual(
            expect.arrayContaining(['lucky:genre:roc', 'lucky:genre:rock']),
        )
    })

    it('lists genres as soon as the word is typed', async () => {
        expect(await playModeChoices('gênero', t)).toHaveLength(10)
    })

    it('are not taken over by the modes in a normal search', async () => {
        expect(await playModeChoices('bohemian', t)).toBeNull()
        expect(djChoice('bohemian', t)).toEqual([])
    })

    it('offer the DJ while nothing is typed', () => {
        expect(values(djChoice('', t))).toEqual(['lucky:dj'])
    })

    it('offer "only this artist" after the first song', () => {
        const tracks = [
            { name: 'One', value: 'Queen - One' },
            { name: 'Two', value: 'Queen - Two' },
        ]

        expect(values(withModeChoices('queen', tracks, t))).toEqual([
            'Queen - One',
            'lucky:artist:Queen',
            'Queen - Two',
        ])
        expect(withModeChoices('queen one', tracks, t)).toEqual(tracks)
    })
})

describe('playMode', () => {
    const first = { title: 'One', author: 'Queen' }
    const commit = jest.fn()
    const settle = jest.fn()
    const reply = jest.fn()
    const editReply = jest.fn()
    const client = { player: {} } as unknown as CustomClient

    function interactionWith({ inVoice = true, now = false } = {}) {
        const channel = {
            id: 'voice-1',
            members: new Map([
                ['user-1', { id: 'user-1', user: { bot: false } }],
                ['bot-1', { id: 'bot-1', user: { bot: true } }],
            ]),
        }
        return {
            guildId: 'guild-1',
            channelId: 'text-1',
            guild: { members: { me: null } },
            user: { id: 'user-1' },
            member: { voice: { channel: inVoice ? channel : null } },
            options: { getBoolean: () => now },
            deferReply: jest.fn(),
            reply,
            editReply,
        } as unknown as ChatInputCommandInteraction
    }
    const queueWith = (currentTrack: unknown) =>
        ({
            currentTrack,
            tracks: { toArray: () => [] },
        }) as unknown as GuildQueue

    beforeEach(() => {
        jest.resetAllMocks()
        pickMock.mockResolvedValue([first])
        reserveMock.mockResolvedValue({ commit, settle })
        replenishMock.mockResolvedValue(true)
    })

    it('reports a rejected first artist play even after the failure reply succeeds', async () => {
        const interaction = interactionWith()
        Object.assign(interaction.options, { getString: () => 'artist Queen' })
        resolveQueueMock.mockReturnValue({ queue: null })
        playMixMock.mockRejectedValueOnce(
            new TypeError('voice connection failed'),
        )

        await playCommand.execute({ client, interaction })

        expect(playMixMock).toHaveBeenCalledTimes(1)
        expect(editReply).toHaveBeenCalledWith(
            expect.objectContaining({ content: 'music.playMode.failed' }),
        )
        expect(commit).not.toHaveBeenCalled()
        expect(settle).toHaveBeenCalledTimes(1)
        expect(takeCommandOutcome(interaction)).toEqual({
            outcome: 'error',
            errorClass: 'TypeError',
        })
    })

    it('starts a session that sticks to the artist', async () => {
        const queue = queueWith(first)
        resolveQueueMock
            .mockReturnValueOnce({ queue: null })
            .mockReturnValueOnce({ queue: null })
            .mockReturnValue({ queue })
        const focus = { kind: 'artist' as const, name: 'Queen' }

        await playMode(client, interactionWith(), focus)

        expect(pickMock.mock.calls[0][0].memberIds).toEqual(['user-1'])
        expect(playMixMock.mock.calls[0][3]).toEqual([first])
        expect(getSessionFocus(queue)).toEqual(focus)
        expect(replenishMock.mock.calls[0][0]).toBe(queue)
        expect(markMock).not.toHaveBeenCalled()
        expect(commit).toHaveBeenCalled()
    })

    it('marks the first DJ song as a pick, not a request', async () => {
        resolveQueueMock.mockReturnValue({ queue: null })

        await playMode(client, interactionWith(), { kind: 'dj' })

        expect(markMock.mock.calls[0][0]).toBe(first)
    })

    it('lets the playing song finish and queues the focus after it', async () => {
        const queue = queueWith({ title: 'Now', author: 'Other' })
        resolveQueueMock.mockReturnValue({ queue })

        await playMode(client, interactionWith(), { kind: 'dj' })

        expect(queueTracksMock.mock.calls[0][2]).toEqual([first])
        expect(playMixMock).not.toHaveBeenCalled()
        expect(moveToTopMock).not.toHaveBeenCalled()
        expect(getSessionFocus(queue)).toEqual({ kind: 'dj' })
    })

    it('skips to the focus right away with now', async () => {
        const queue = queueWith({ title: 'Now', author: 'Other' })
        resolveQueueMock.mockReturnValue({ queue })

        await playMode(client, interactionWith({ now: true }), { kind: 'dj' })

        expect(moveToTopMock).toHaveBeenCalledWith(queue, first, true)
    })

    it('changes nothing when the artist has no songs', async () => {
        const queue = queueWith({ title: 'Now', author: 'Other' })
        resolveQueueMock.mockReturnValue({ queue })
        pickMock.mockResolvedValue([])

        await playMode(client, interactionWith(), {
            kind: 'artist',
            name: 'Nobody',
        })

        expect(getSessionFocus(queue)).toBeUndefined()
        expect(commit).not.toHaveBeenCalled()
        expect(settle).toHaveBeenCalled()
        expect(editReply).toHaveBeenCalled()
    })

    it('refuses in private when nobody is in a voice channel', async () => {
        await playMode(client, interactionWith({ inVoice: false }), {
            kind: 'dj',
        })

        expect(reply.mock.calls[0][0].ephemeral).toBe(true)
        expect(pickMock).not.toHaveBeenCalled()
    })
})
