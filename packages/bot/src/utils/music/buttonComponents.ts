import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js'
import { getFrontendOrigin } from '../general/frontendOrigin'
import type { GuildQueue } from 'discord-player'
import { QueueRepeatMode } from 'discord-player'
import type { TFunction } from 'i18next'
import {
    MUSIC_BUTTON_IDS,
    PLAY_NOW_BUTTON_PREFIX,
    QUEUE_BUTTON_PREFIX,
    LEADERBOARD_BUTTON_PREFIX,
} from '../../types/musicButtons'
import { repeatQueuePrevious } from './repeatQueuePrevious'

/** "Play now" on a queued song's /play reply: jumps the queue and skips. */
export function createPlayNowRow(
    trackId: string,
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${PLAY_NOW_BUTTON_PREFIX}${trackId}`)
            .setEmoji('⏭️')
            .setLabel(t('music.buttons.playNow'))
            .setStyle(ButtonStyle.Secondary),
    )
}

export function createMusicControlButtons(
    queue: GuildQueue,
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    const isPaused = queue.node.isPaused()
    const hasHistory =
        queue.history.tracks.data.length > 0 ||
        repeatQueuePrevious(queue) !== null
    const canShuffle = queue.tracks.size >= 2

    const previousButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.PREVIOUS)
        .setEmoji('⏮️')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!hasHistory)

    const pauseResumeButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.PAUSE_RESUME)
        .setLabel(isPaused ? t('music.panel.resume') : t('music.panel.pause'))
        .setEmoji('⏯️')
        .setStyle(ButtonStyle.Primary)

    const skipButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.SKIP)
        .setEmoji('⏭️')
        .setStyle(ButtonStyle.Secondary)

    const shuffleButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.SHUFFLE)
        .setEmoji('🔀')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!canShuffle)

    const loopButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.LOOP)
        .setEmoji('🔁')
        .setStyle(ButtonStyle.Secondary)

    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        previousButton,
        pauseResumeButton,
        skipButton,
        shuffleButton,
        loopButton,
    )
}

export function createMusicActionButtons(
    queue: GuildQueue,
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> {
    const isAutoplay = queue.repeatMode === QueueRepeatMode.AUTOPLAY

    const stopButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.STOP)
        .setEmoji('⏹️')
        .setLabel(t('music.panel.stop'))
        .setStyle(ButtonStyle.Danger)

    const clearQueueButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.CLEAR_QUEUE)
        .setEmoji('🗑️')
        .setLabel(t('music.buttons.clearQueue'))
        .setStyle(ButtonStyle.Secondary)

    const clearAutoplayButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.CLEAR_AUTOPLAY)
        .setEmoji('🤖')
        .setLabel(t('music.buttons.clearAutoplay'))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(!isAutoplay)

    // Thumbs feedback (#2658): rates the track playing now for autoplay.
    const likeButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.LIKE)
        .setEmoji('👍')
        .setStyle(ButtonStyle.Secondary)

    const dislikeButton = new ButtonBuilder()
        .setCustomId(MUSIC_BUTTON_IDS.DISLIKE)
        .setEmoji('👎')
        .setStyle(ButtonStyle.Secondary)

    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        stopButton,
        clearQueueButton,
        clearAutoplayButton,
        likeButton,
        dislikeButton,
    )
}

/** Button labels for the now-playing panel, already translated. */
export type NowPlayingButtonLabels = {
    previous: string
    pause: string
    resume: string
    skip: string
    stop: string
    shuffle: string
    queue: string
    loop: Record<'off' | 'track' | 'queue' | 'autoplay', string>
    /** Label of the link button to the web player; no button without it. */
    openPlayer?: string
}

const LOOP_LABEL_KEY: Record<number, keyof NowPlayingButtonLabels['loop']> = {
    [QueueRepeatMode.OFF]: 'off',
    [QueueRepeatMode.TRACK]: 'track',
    [QueueRepeatMode.QUEUE]: 'queue',
    [QueueRepeatMode.AUTOPLAY]: 'autoplay',
}

/** The web player, when the dashboard origin is configured. */
function webPlayerUrl(): string | null {
    const origin = getFrontendOrigin()
    return origin ? `${origin}/music` : null
}

/**
 * The now-playing panel: every control in sight, each one labelled with what
 * it does now (Pause turns into Resume, the repeat button names its mode), so
 * nobody has to guess what an emoji means or open a second menu.
 */
export function createNowPlayingButtons(
    queue: GuildQueue,
    labels: NowPlayingButtonLabels,
): ActionRowBuilder<ButtonBuilder>[] {
    const isPaused = queue.node.isPaused()
    const hasHistory =
        queue.history.tracks.data.length > 0 ||
        repeatQueuePrevious(queue) !== null
    const canShuffle = queue.tracks.size >= 2
    const loopKey = LOOP_LABEL_KEY[queue.repeatMode] ?? 'off'

    const playback = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.PREVIOUS)
            .setEmoji('⏮️')
            .setLabel(labels.previous)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(!hasHistory),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.PAUSE_RESUME)
            .setEmoji(isPaused ? '▶️' : '⏸️')
            .setLabel(isPaused ? labels.resume : labels.pause)
            .setStyle(isPaused ? ButtonStyle.Success : ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.SKIP)
            .setEmoji('⏭️')
            .setLabel(labels.skip)
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.LIKE)
            .setEmoji('👍')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.DISLIKE)
            .setEmoji('👎')
            .setStyle(ButtonStyle.Secondary),
    )

    const queueButtons = [
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.LOOP)
            .setEmoji('🔁')
            .setLabel(labels.loop[loopKey])
            .setStyle(
                loopKey === 'off' ? ButtonStyle.Secondary : ButtonStyle.Success,
            ),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.SHUFFLE)
            .setEmoji('🔀')
            .setLabel(labels.shuffle)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(!canShuffle),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.QUEUE)
            .setEmoji('📜')
            .setLabel(labels.queue)
            .setStyle(ButtonStyle.Secondary),
    ]
    const playerUrl = labels.openPlayer ? webPlayerUrl() : null
    if (playerUrl && labels.openPlayer) {
        queueButtons.push(
            new ButtonBuilder()
                .setURL(playerUrl)
                .setEmoji('🎛️')
                .setLabel(labels.openPlayer)
                .setStyle(ButtonStyle.Link),
        )
    }
    // Stop ends the whole session, so it sits last, away from Skip.
    queueButtons.push(
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.STOP)
            .setEmoji('⏹️')
            .setLabel(labels.stop)
            .setStyle(ButtonStyle.Danger),
    )
    const queueRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
        ...queueButtons,
    )

    return [playback, queueRow]
}

/**
 * The compact row older now-playing messages carry (pause, skip, thumbs,
 * "More"). Kept so a button press on one of those still redraws it.
 */
export function createLegacyNowPlayingRow(
    queue: GuildQueue,
    moreLabel: string,
): ActionRowBuilder<ButtonBuilder> {
    const isPaused = queue.node.isPaused()

    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.PAUSE_RESUME)
            .setEmoji(isPaused ? '▶️' : '⏸️')
            .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.SKIP)
            .setEmoji('⏭️')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.LIKE)
            .setEmoji('👍')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.DISLIKE)
            .setEmoji('👎')
            .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
            .setCustomId(MUSIC_BUTTON_IDS.MORE_CONTROLS)
            .setEmoji('🎛️')
            .setLabel(moreLabel)
            .setStyle(ButtonStyle.Secondary),
    )
}

type MessageRowLike = {
    components: readonly { customId?: string | null; label?: string | null }[]
}

/**
 * Rebuilds the music rows of a message after a button changed the player
 * state, keeping each message's own layout: the compact now-playing row stays
 * compact and rows the music buttons do not own (queue pages) stay as they
 * are. A message without rows gets the full two-row panel.
 *
 * The full now-playing panel (the one with a Queue button) is rebuilt whole
 * with its own labels. Rebuilding its rows one by one mixed two layouts and
 * repeated Loop and Shuffle, which Discord refuses (LUCKY-8S).
 */
export function refreshMusicComponents(
    rows: readonly MessageRowLike[] | undefined,
    queue: GuildQueue,
    t: TFunction,
    panelLabels?: NowPlayingButtonLabels,
): ActionRowBuilder<ButtonBuilder>[] {
    const isNowPlayingPanel = rows?.some((row) =>
        row.components.some((c) => c.customId === MUSIC_BUTTON_IDS.QUEUE),
    )
    if (rows && isNowPlayingPanel) {
        return panelLabels
            ? createNowPlayingButtons(queue, panelLabels)
            : rows.map((row) =>
                  ActionRowBuilder.from<ButtonBuilder>(row as never),
              )
    }
    if (!rows?.length) {
        return [
            createMusicControlButtons(queue, t),
            createMusicActionButtons(queue, t),
        ]
    }
    return rows.map((row) => {
        const more = row.components.find(
            (c) => c.customId === MUSIC_BUTTON_IDS.MORE_CONTROLS,
        )
        if (more) return createLegacyNowPlayingRow(queue, more.label ?? '')
        const ids = new Set(row.components.map((c) => c.customId))
        if (ids.has(MUSIC_BUTTON_IDS.PAUSE_RESUME)) {
            return createMusicControlButtons(queue, t)
        }
        if (ids.has(MUSIC_BUTTON_IDS.STOP)) {
            return createMusicActionButtons(queue, t)
        }
        return ActionRowBuilder.from<ButtonBuilder>(row as never)
    })
}

export function createQueuePaginationButtons(
    currentPage: number,
    totalPages: number,
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> | null {
    if (totalPages <= 1) {
        return null
    }

    const isFirstPage = currentPage === 0
    const isLastPage = currentPage === totalPages - 1

    const previousButton = new ButtonBuilder()
        .setCustomId(`${QUEUE_BUTTON_PREFIX}_${currentPage - 1}`)
        .setEmoji('◀️')
        .setLabel(t('general.pagination.previous'))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(isFirstPage)

    const pageIndicatorButton = new ButtonBuilder()
        .setCustomId('page_indicator')
        .setLabel(
            t('general.pagination.page', {
                page: currentPage + 1,
                total: totalPages,
            }),
        )
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)

    const nextButton = new ButtonBuilder()
        .setCustomId(`${QUEUE_BUTTON_PREFIX}_${currentPage + 1}`)
        .setEmoji('▶️')
        .setLabel(t('general.pagination.next'))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(isLastPage)

    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        previousButton,
        pageIndicatorButton,
        nextButton,
    )
}

export function createLeaderboardPaginationButtons(
    currentPage: number,
    totalPages: number,
    t: TFunction,
): ActionRowBuilder<ButtonBuilder> | null {
    if (totalPages <= 1) {
        return null
    }

    const isFirstPage = currentPage === 0
    const isLastPage = currentPage === totalPages - 1

    const previousButton = new ButtonBuilder()
        .setCustomId(`${LEADERBOARD_BUTTON_PREFIX}_${currentPage - 1}`)
        .setEmoji('◀️')
        .setLabel(t('general.pagination.previous'))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(isFirstPage)

    const pageIndicatorButton = new ButtonBuilder()
        .setCustomId('leaderboard_page_indicator')
        .setLabel(
            t('general.pagination.page', {
                page: currentPage + 1,
                total: totalPages,
            }),
        )
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)

    const nextButton = new ButtonBuilder()
        .setCustomId(`${LEADERBOARD_BUTTON_PREFIX}_${currentPage + 1}`)
        .setEmoji('▶️')
        .setLabel(t('general.pagination.next'))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(isLastPage)

    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        previousButton,
        pageIndicatorButton,
        nextButton,
    )
}
