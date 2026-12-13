import { partial } from '../../../tests/utils/partial.js'
import type { GuildQueue } from 'discord-player'
import {
    createMusicControlButtons,
    createMusicActionButtons,
    createQueuePaginationButtons,
    createLeaderboardPaginationButtons,
    createNowPlayingButtons,
    refreshMusicComponents,
} from './buttonComponents'
import {
    MUSIC_BUTTON_IDS,
    QUEUE_BUTTON_PREFIX,
    LEADERBOARD_BUTTON_PREFIX,
} from '../../types/musicButtons'
import { translatorFor } from '../../i18n'
import { rememberFinishedTrack } from './repeatQueuePrevious'

const t = translatorFor('en')
const tPt = translatorFor('pt-BR')

jest.mock('discord.js', () => {
    class MockButtonBuilder {
        setCustomId = jest.fn().mockReturnThis()
        setEmoji = jest.fn().mockReturnThis()
        setLabel = jest.fn().mockReturnThis()
        setStyle = jest.fn().mockReturnThis()
        setDisabled = jest.fn().mockReturnThis()
        setURL = jest.fn().mockReturnThis()
    }
    const rowInner = { addComponents: jest.fn() }
    rowInner.addComponents.mockReturnValue(rowInner)
    const ActionRowBuilder = Object.assign(
        jest.fn(() => rowInner),
        { from: jest.fn((row: unknown) => ({ keptRow: row })) },
    )
    return {
        ActionRowBuilder,
        ButtonBuilder: MockButtonBuilder,
        ButtonStyle: {
            Primary: 'PRIMARY',
            Secondary: 'SECONDARY',
            Danger: 'DANGER',
            Success: 'SUCCESS',
            Link: 'LINK',
        },
    }
})

jest.mock('discord-player', () => ({
    QueueRepeatMode: { OFF: 0, TRACK: 1, QUEUE: 2, AUTOPLAY: 3 },
}))

function getRow(): { addComponents: jest.Mock } {
    const { ActionRowBuilder } = jest.requireMock('discord.js') as {
        ActionRowBuilder: jest.Mock
    }
    return ActionRowBuilder.mock.results[0]?.value as {
        addComponents: jest.Mock
    }
}

function createMockQueue(
    isPaused: boolean,
    historyLength: number,
    tracksSize: number,
    repeatMode = 0,
) {
    return {
        node: { isPaused: jest.fn(() => isPaused) },
        history: { tracks: { data: new Array(historyLength).fill({}) } },
        tracks: {
            size: tracksSize,
            toArray: () => new Array(tracksSize).fill({}),
        },
        repeatMode,
    }
}

beforeEach(() => {
    const { ActionRowBuilder } = jest.requireMock('discord.js') as {
        ActionRowBuilder: jest.Mock
    }
    const rowInner = { addComponents: jest.fn().mockReturnThis() }
    ActionRowBuilder.mockReturnValue(rowInner)
})

describe('createMusicControlButtons', () => {
    it('calls addComponents with 5 buttons', () => {
        const queue = createMockQueue(false, 0, 0)
        createMusicControlButtons(partial<GuildQueue>(queue), t)
        const row = getRow()
        const [call] = row.addComponents.mock.calls
        expect((call as unknown[]).length).toBe(5)
    })

    it('labels the pause button Resume while paused and Pause while playing', () => {
        freshRowPerCall()
        const paused = createMusicControlButtons(
            partial(createMockQueue(true, 0, 0)),
            t,
        )
        expect(buttonsOf(paused)[1].setLabel).toHaveBeenCalledWith('Resume')
        const playing = createMusicControlButtons(
            partial(createMockQueue(false, 0, 0)),
            t,
        )
        expect(buttonsOf(playing)[1].setLabel).toHaveBeenCalledWith('Pause')
    })

    it('disables Back without history and Shuffle with under two tracks', () => {
        freshRowPerCall()
        const row = createMusicControlButtons(
            partial(createMockQueue(false, 0, 1)),
            t,
        )
        expect(disabledOf(row)).toEqual([
            true,
            undefined,
            undefined,
            true,
            undefined,
        ])
    })

    it('enables Back with history and Shuffle with two tracks', () => {
        freshRowPerCall()
        const row = createMusicControlButtons(
            partial(createMockQueue(false, 1, 2)),
            t,
        )
        expect(disabledOf(row)).toEqual([
            false,
            undefined,
            undefined,
            false,
            undefined,
        ])
    })
})

describe('createMusicActionButtons', () => {
    beforeEach(freshRowPerCall)

    it('calls addComponents with 5 buttons', () => {
        const row = createMusicActionButtons(
            partial(createMockQueue(false, 0, 0)),
            t,
        )
        expect(buttonsOf(row)).toHaveLength(5)
    })

    it('enables Clear Autoplay only while autoplay is on', () => {
        const autoplay = createMusicActionButtons(
            partial(createMockQueue(false, 0, 0, 3)),
            t,
        )
        expect(disabledOf(autoplay)[2]).toBe(false)
        const off = createMusicActionButtons(
            partial(createMockQueue(false, 0, 0, 0)),
            t,
        )
        expect(disabledOf(off)[2]).toBe(true)
    })
})

describe.each([
    [
        'createQueuePaginationButtons',
        createQueuePaginationButtons,
        QUEUE_BUTTON_PREFIX,
    ],
    [
        'createLeaderboardPaginationButtons',
        createLeaderboardPaginationButtons,
        LEADERBOARD_BUTTON_PREFIX,
    ],
] as const)('%s', (_name, build, prefix) => {
    beforeEach(freshRowPerCall)

    it('returns null when totalPages <= 1', () => {
        expect(build(0, 1, t)).toBeNull()
        expect(build(0, 0, t)).toBeNull()
    })

    it('shows previous, page indicator and next for a multi-page list', () => {
        const row = build(1, 3, t)
        expect(buttonsOf(row)).toHaveLength(3)
        expect(buttonsOf(row)[1].setLabel).toHaveBeenCalledWith('Page 2/3')
        expect(disabledOf(row)).toEqual([false, true, false])
    })

    it('disables Previous on the first page', () => {
        expect(disabledOf(build(0, 5, t))).toEqual([true, true, false])
    })

    it('disables Next on the last page', () => {
        expect(disabledOf(build(4, 5, t))).toEqual([false, true, true])
    })

    it('points Previous and Next at the neighbouring pages', () => {
        const [prev, , next] = idsOf(build(2, 5, t))
        expect(prev).toBe(`${prefix}_1`)
        expect(next).toBe(`${prefix}_3`)
    })
})

type MockRow = { addComponents: jest.Mock }
type MockButton = {
    setCustomId: jest.Mock
    setEmoji: jest.Mock
    setLabel: jest.Mock
    setStyle: jest.Mock
}

function freshRowPerCall(): void {
    const { ActionRowBuilder } = jest.requireMock('discord.js') as {
        ActionRowBuilder: jest.Mock
    }
    ActionRowBuilder.mockImplementation(() => {
        const row = { addComponents: jest.fn() }
        row.addComponents.mockReturnValue(row)
        return row
    })
}

function buttonsOf(row: unknown): MockButton[] {
    return (row as MockRow).addComponents.mock.calls[0] as MockButton[]
}

function disabledOf(row: unknown): (boolean | undefined)[] {
    return buttonsOf(row).map(
        (button) =>
            (button as unknown as { setDisabled: jest.Mock }).setDisabled.mock
                .calls[0]?.[0] as boolean | undefined,
    )
}

function idsOf(row: unknown): string[] {
    return buttonsOf(row).map(
        (button) => button.setCustomId.mock.calls[0][0] as string,
    )
}

const LABELS = {
    previous: 'Voltar',
    pause: 'Pausar',
    resume: 'Continuar',
    skip: 'Pular',
    stop: 'Parar',
    shuffle: 'Embaralhar',
    queue: 'Fila',
    loop: {
        off: 'Repetir',
        track: 'Repetindo a faixa',
        queue: 'Repetindo a fila',
        autoplay: 'Autoplay',
    },
}

describe('createNowPlayingButtons', () => {
    beforeEach(freshRowPerCall)

    it('shows every control in two labelled rows, no hidden menu', () => {
        const [playback, queueRow] = createNowPlayingButtons(
            partial(createMockQueue(false, 1, 3)),
            LABELS,
        )

        expect(idsOf(playback)).toEqual([
            MUSIC_BUTTON_IDS.PREVIOUS,
            MUSIC_BUTTON_IDS.PAUSE_RESUME,
            MUSIC_BUTTON_IDS.SKIP,
            MUSIC_BUTTON_IDS.LIKE,
            MUSIC_BUTTON_IDS.DISLIKE,
        ])
        // Stop ends the session: last, away from Skip.
        expect(idsOf(queueRow)).toEqual([
            MUSIC_BUTTON_IDS.LOOP,
            MUSIC_BUTTON_IDS.SHUFFLE,
            MUSIC_BUTTON_IDS.QUEUE,
            MUSIC_BUTTON_IDS.STOP,
        ])
        const labels = buttonsOf(playback).map(
            (button) => button.setLabel.mock.calls[0]?.[0],
        )
        expect(labels).toEqual([
            'Voltar',
            'Pausar',
            'Pular',
            undefined,
            undefined,
        ])
    })

    it('links to the web player before Stop when the site is configured', () => {
        const previous = process.env.WEBAPP_FRONTEND_URL
        process.env.WEBAPP_FRONTEND_URL = 'https://lucky.example'
        try {
            const [, queueRow] = createNowPlayingButtons(
                partial(createMockQueue(false, 1, 3)),
                { ...LABELS, openPlayer: 'Abrir player' },
            )
            const buttons = buttonsOf(queueRow) as unknown as Array<{
                setURL: jest.Mock
                setLabel: jest.Mock
                setCustomId: jest.Mock
            }>
            expect(buttons).toHaveLength(5)
            expect(buttons[3].setURL).toHaveBeenCalledWith(
                'https://lucky.example/music',
            )
            expect(buttons[3].setLabel).toHaveBeenCalledWith('Abrir player')
            expect(buttons[4].setCustomId).toHaveBeenCalledWith(
                MUSIC_BUTTON_IDS.STOP,
            )
        } finally {
            if (previous === undefined) delete process.env.WEBAPP_FRONTEND_URL
            else process.env.WEBAPP_FRONTEND_URL = previous
        }
    })

    it('turns Pause into Resume while paused', () => {
        const [playing] = createNowPlayingButtons(
            partial(createMockQueue(false, 0, 0)),
            LABELS,
        )
        const [paused] = createNowPlayingButtons(
            partial(createMockQueue(true, 0, 0)),
            LABELS,
        )

        expect(buttonsOf(playing)[1].setEmoji).toHaveBeenCalledWith('⏸️')
        expect(buttonsOf(playing)[1].setLabel).toHaveBeenCalledWith('Pausar')
        expect(buttonsOf(paused)[1].setEmoji).toHaveBeenCalledWith('▶️')
        expect(buttonsOf(paused)[1].setLabel).toHaveBeenCalledWith('Continuar')
    })

    it('names the repeat mode on the repeat button', () => {
        const [, off] = createNowPlayingButtons(
            partial(createMockQueue(false, 0, 0, 0)),
            LABELS,
        )
        const [, track] = createNowPlayingButtons(
            partial(createMockQueue(false, 0, 0, 1)),
            LABELS,
        )

        expect(buttonsOf(off)[0].setLabel).toHaveBeenCalledWith('Repetir')
        expect(buttonsOf(off)[0].setStyle).toHaveBeenCalledWith('SECONDARY')
        expect(buttonsOf(track)[0].setLabel).toHaveBeenCalledWith(
            'Repetindo a faixa',
        )
        expect(buttonsOf(track)[0].setStyle).toHaveBeenCalledWith('SUCCESS')
    })

    it('disables Back without history and Shuffle with under two tracks', () => {
        const [playback, queueRow] = createNowPlayingButtons(
            partial(createMockQueue(false, 0, 1)),
            LABELS,
        )

        expect(
            (buttonsOf(playback)[0] as unknown as { setDisabled: jest.Mock })
                .setDisabled,
        ).toHaveBeenCalledWith(true)
        expect(
            (buttonsOf(queueRow)[1] as unknown as { setDisabled: jest.Mock })
                .setDisabled,
        ).toHaveBeenCalledWith(true)
    })
})

describe('Back on a repeating queue', () => {
    // A queue on repeat whose last finished track sits at its tail.
    function repeatingQueue() {
        const queue = createMockQueue(false, 0, 3, 2)
        const upcoming = [{}, {}, {}]
        queue.tracks.toArray = () => upcoming
        rememberFinishedTrack(partial<GuildQueue>(queue), partial(upcoming[2]))
        return queue
    }

    it('keeps Back disabled on the first pass, before any song finished', () => {
        freshRowPerCall()
        const row = createMusicControlButtons(
            partial(createMockQueue(false, 0, 3, 2)),
            t,
        )
        expect(disabledOf(row)[0]).toBe(true)
    })

    // discord-player moves every finished track of a repeating queue out of
    // the history onto the end of the queue: the history stays empty, and
    // Back used to stay greyed out for the whole session.
    it('enables Back in the control row with an empty history', () => {
        freshRowPerCall()
        const row = createMusicControlButtons(partial(repeatingQueue()), t)
        expect(disabledOf(row)[0]).toBe(false)
    })

    it('enables Back in the now-playing panel with an empty history', () => {
        freshRowPerCall()
        const [playback] = createNowPlayingButtons(
            partial(repeatingQueue()),
            LABELS,
        )
        expect(
            (buttonsOf(playback)[0] as unknown as { setDisabled: jest.Mock })
                .setDisabled,
        ).toHaveBeenCalledWith(false)
    })

    it('keeps Back disabled when the repeating queue is empty', () => {
        freshRowPerCall()
        const row = createMusicControlButtons(
            partial(createMockQueue(false, 0, 0, 2)),
            t,
        )
        expect(disabledOf(row)[0]).toBe(true)
    })
})

describe('refreshMusicComponents', () => {
    beforeEach(freshRowPerCall)

    const row = (...ids: string[]) => ({
        components: ids.map((customId) => ({
            customId,
            label: customId === MUSIC_BUTTON_IDS.MORE_CONTROLS ? 'Más' : null,
        })),
    })

    it('keeps the compact now-playing row compact, with its own label', () => {
        const [refreshed] = refreshMusicComponents(
            [
                row(
                    MUSIC_BUTTON_IDS.PAUSE_RESUME,
                    MUSIC_BUTTON_IDS.SKIP,
                    MUSIC_BUTTON_IDS.LIKE,
                    MUSIC_BUTTON_IDS.DISLIKE,
                    MUSIC_BUTTON_IDS.MORE_CONTROLS,
                ),
            ],
            partial(createMockQueue(true, 0, 0)),
            t,
        )

        expect(idsOf(refreshed)).toContain(MUSIC_BUTTON_IDS.MORE_CONTROLS)
        expect(buttonsOf(refreshed)[4].setLabel).toHaveBeenCalledWith('Más')
    })

    it('rebuilds the two full rows of the controls panel', () => {
        const rows = refreshMusicComponents(
            [
                row(MUSIC_BUTTON_IDS.PREVIOUS, MUSIC_BUTTON_IDS.PAUSE_RESUME),
                row(MUSIC_BUTTON_IDS.STOP, MUSIC_BUTTON_IDS.CLEAR_QUEUE),
            ],
            partial(createMockQueue(false, 0, 0)),
            t,
        )

        expect(rows).toHaveLength(2)
        expect(idsOf(rows[0])).toContain(MUSIC_BUTTON_IDS.PREVIOUS)
        expect(idsOf(rows[1])).toContain(MUSIC_BUTTON_IDS.STOP)
    })

    it('keeps rows it does not own, like the queue pages, as they are', () => {
        const pages = row('queue_page_0', 'page_indicator', 'queue_page_2')
        const rows = refreshMusicComponents(
            [
                row(MUSIC_BUTTON_IDS.PREVIOUS, MUSIC_BUTTON_IDS.PAUSE_RESUME),
                pages,
            ],
            partial(createMockQueue(false, 0, 0)),
            t,
        )

        expect(rows).toHaveLength(2)
        expect(rows[1]).toEqual({ keptRow: pages })
    })

    it('falls back to the full panel when the message has no rows', () => {
        const rows = refreshMusicComponents(
            undefined,
            partial(createMockQueue(false, 0, 0)),
            t,
        )

        expect(rows).toHaveLength(2)
        expect(idsOf(rows[0])).toContain(MUSIC_BUTTON_IDS.PAUSE_RESUME)
        expect(idsOf(rows[1])).toContain(MUSIC_BUTTON_IDS.STOP)
    })

    const panelRows = () => [
        row(
            MUSIC_BUTTON_IDS.PREVIOUS,
            MUSIC_BUTTON_IDS.PAUSE_RESUME,
            MUSIC_BUTTON_IDS.SKIP,
            MUSIC_BUTTON_IDS.STOP,
        ),
        row(
            MUSIC_BUTTON_IDS.LOOP,
            MUSIC_BUTTON_IDS.SHUFFLE,
            MUSIC_BUTTON_IDS.QUEUE,
            MUSIC_BUTTON_IDS.LIKE,
            MUSIC_BUTTON_IDS.DISLIKE,
        ),
    ]
    const labels = {
        previous: 'Previous',
        pause: 'Pause',
        resume: 'Resume',
        skip: 'Skip',
        stop: 'Stop',
        shuffle: 'Shuffle',
        queue: 'Queue',
        loop: {
            off: 'Repeat: off',
            track: 'Repeat: song',
            queue: 'Repeat: queue',
            autoplay: 'Autoplay',
        },
    }

    it('rebuilds the now-playing panel whole, without repeated buttons (LUCKY-8S)', () => {
        const rows = refreshMusicComponents(
            panelRows(),
            partial(createMockQueue(false, 0, 0)),
            t,
            labels,
        )

        expect(rows).toHaveLength(2)
        const ids = [...idsOf(rows[0]), ...idsOf(rows[1])]
        expect(new Set(ids).size).toBe(ids.length)
        expect(idsOf(rows[0])).toContain(MUSIC_BUTTON_IDS.SKIP)
        expect(idsOf(rows[1])).toContain(MUSIC_BUTTON_IDS.STOP)
    })

    it('keeps the now-playing panel as it is when no labels are given', () => {
        const rows = panelRows()
        const refreshed = refreshMusicComponents(
            rows,
            partial(createMockQueue(false, 0, 0)),
            t,
        )

        expect(refreshed).toEqual([{ keptRow: rows[0] }, { keptRow: rows[1] }])
    })
})

describe('button labels follow the server language', () => {
    it('labels the controls and the page buttons in Portuguese', () => {
        freshRowPerCall()
        const controls = createMusicControlButtons(
            partial(createMockQueue(true, 0, 0)),
            tPt,
        )
        expect(buttonsOf(controls)[1].setLabel).toHaveBeenCalledWith(
            'Continuar',
        )

        const actions = createMusicActionButtons(
            partial(createMockQueue(false, 0, 0)),
            tPt,
        )
        const [stop, clear, clearAutoplay] = buttonsOf(actions)
        expect(stop.setLabel).toHaveBeenCalledWith('Parar')
        expect(clear.setLabel).toHaveBeenCalledWith('Limpar')
        expect(clearAutoplay.setLabel).toHaveBeenCalledWith('Limpar autoplay')

        const pages = createQueuePaginationButtons(1, 3, tPt)
        const [prev, indicator, next] = buttonsOf(pages)
        expect(prev.setLabel).toHaveBeenCalledWith('Anterior')
        expect(indicator.setLabel).toHaveBeenCalledWith('Página 2/3')
        expect(next.setLabel).toHaveBeenCalledWith('Próxima')
    })
})
