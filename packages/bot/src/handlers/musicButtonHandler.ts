import { discardQueuedReplacements } from './player/replacementHealth'
import { clearStatusBeforeLeaving } from './player/voiceChannelStatusService'
import { invalidatePrewarm } from './player/prewarmIdentity'
import { endSession } from '../services/musicManagement/sessionEndReason'
import {
    type ActionRowBuilder,
    type ButtonBuilder,
    type ButtonInteraction,
    escapeMarkdown,
} from 'discord.js'
import { QueueRepeatMode } from 'discord-player'
import { debugLog, errorLog, infoLog } from '@lucky/shared/utils'
import { createErrorEmbed, createSuccessEmbed } from '../utils/general/embeds'
import {
    MUSIC_BUTTON_IDS,
    PLAY_NOW_BUTTON_PREFIX,
    QUEUE_BUTTON_PREFIX,
    LEADERBOARD_BUTTON_PREFIX,
} from '../types/musicButtons'
import {
    createMusicControlButtons,
    createMusicActionButtons,
    createLeaderboardPaginationButtons,
    refreshMusicComponents,
} from '../utils/music/buttonComponents'
import { createQueueEmbed } from '../functions/music/commands/queue/queueEmbed'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { translatorFor } from '../i18n'
import {
    voiceChannelRefusal,
    voiceChannelRefusalEmbed,
    djOnlyEmbed,
    interactionMayControlMusic,
} from '../utils/command/commandValidations'
import { shuffleQueue } from '../services/musicManagement/queueManipulation'
import { playRepeatQueuePrevious } from '../utils/music/repeatQueuePrevious'
import type { GuildQueue } from 'discord-player'
import { resolveGuildQueue } from '../services/musicManagement/queueResolver'
import type { CustomClient } from '../types'
import { buildListPageEmbed } from '../utils/general/responseEmbeds'
import { levelService } from '@lucky/shared/services'
import { setReplenishSuppressed } from '../services/musicManagement/replenishSuppressionStore'
import { turnAutoplayOff } from './player/autoplayToggle'
import { playQueuedNow } from './player/playQueuedNow'
import { buildPlayResponseEmbed } from '../utils/music/nowPlayingEmbed'
import { resumeAutoplay } from './player/autoplayFailureStreak'
import { scheduleFollowUpCleanup } from './player/replyCleanup'
import { buildTasteArtistRow } from '../services/musicTaste/tasteArtistButtons'
import { voteAskAfterLike } from '../services/topgg/voteAsk'
import {
    getSongInfoMessage,
    panelLabelsForGuild,
    refreshNowPlayingPanel,
    scheduleNowPlayingRefresh,
} from './player/nowPlayingDisplay'
import {
    captureAutoplayTrack,
    maybePromptAutoplayFeedback,
} from '../services/musicRecommendation/autoplayFeedbackPrompt'
import { recommendationFeedbackService } from '../services/musicRecommendation/feedbackService'
import {
    isExpiredInteractionError,
    recordExpiredInteraction,
} from '../utils/general/expiredInteraction'
import { prepareIntentionalStop } from '../services/musicManagement/intentionalStop'

type NonNullQueue = GuildQueue

/**
 * Buttons that change what plays. With a DJ role set, only the role and
 * server managers press them, the same as the slash commands; the queue view,
 * its pages and 👍/👎 stay open to every listener.
 */
const DJ_BUTTONS: ReadonlySet<string> = new Set([
    MUSIC_BUTTON_IDS.PREVIOUS,
    MUSIC_BUTTON_IDS.PAUSE_RESUME,
    MUSIC_BUTTON_IDS.SKIP,
    MUSIC_BUTTON_IDS.SHUFFLE,
    MUSIC_BUTTON_IDS.LOOP,
    MUSIC_BUTTON_IDS.STOP,
    MUSIC_BUTTON_IDS.CLEAR_QUEUE,
    MUSIC_BUTTON_IDS.CLEAR_AUTOPLAY,
])

/**
 * Buttons that act before Discord confirms the press: waiting for it held
 * back the sound for ~0.3 s (p50) on every skip, pause and stop. Their
 * handlers await the acknowledgement before writing anything to Discord.
 */
const INSTANT_BUTTONS: ReadonlySet<string> = new Set([
    MUSIC_BUTTON_IDS.PAUSE_RESUME,
    MUSIC_BUTTON_IDS.SKIP,
    MUSIC_BUTTON_IDS.STOP,
])

export async function handleMusicButtonInteraction(
    interaction: ButtonInteraction,
): Promise<void> {
    const acknowledged = interaction.deferUpdate()
    // Awaited below; this only keeps an early failure from being unhandled.
    acknowledged.catch(() => {})
    try {
        if (!INSTANT_BUTTONS.has(interaction.customId)) await acknowledged

        // XP leaderboard pages are not music controls: no voice or queue needed.
        if (interaction.customId.startsWith(LEADERBOARD_BUTTON_PREFIX)) {
            await handleLeaderboardPage(interaction)
            return
        }

        const { queue, source, diagnostics } = resolveGuildQueue(
            interaction.client as unknown as Pick<CustomClient, 'player'>,
            interaction.guildId ?? '',
        )
        // Only members listening with the bot may drive it (#3266).
        // A rating belongs to someone listening, manager or not.
        const isRating =
            interaction.customId === MUSIC_BUTTON_IDS.LIKE ||
            interaction.customId === MUSIC_BUTTON_IDS.DISLIKE
        const refusal = voiceChannelRefusal(interaction, queue, {
            allowManagers: !isRating,
        })
        if (refusal) {
            await acknowledged
            const t = await translatorForInteraction(interaction)
            await interaction.followUp({
                embeds: [voiceChannelRefusalEmbed(t, refusal)],
                ephemeral: true,
            })
            return
        }
        if (!queue) {
            debugLog({
                message: 'Music button interaction could not resolve queue',
                data: {
                    customId: interaction.customId,
                    guildId: interaction.guildId,
                    source,
                    diagnostics,
                },
            })
            await acknowledged
            const t = await translatorForInteraction(interaction)
            await interaction.followUp({
                embeds: [
                    createErrorEmbed(
                        t('music.errors.nothingPlayingTitle'),
                        t('music.errors.nothingPlaying'),
                    ),
                ],
                ephemeral: true,
            })
            return
        }

        if (
            (DJ_BUTTONS.has(interaction.customId) ||
                interaction.customId.startsWith(PLAY_NOW_BUTTON_PREFIX)) &&
            !(await interactionMayControlMusic(
                interaction,
                interaction.guildId ?? '',
            ))
        ) {
            await acknowledged
            const t = await translatorForInteraction(interaction)
            await interaction.followUp({
                embeds: [djOnlyEmbed(t)],
                ephemeral: true,
            })
            return
        }

        await routeButtonAction(interaction, queue, acknowledged)
    } catch (error) {
        if (isExpiredInteractionError(error)) {
            recordExpiredInteraction('music_button', interaction.guildId)
            return
        }
        errorLog({
            message: 'Music button interaction error',
            error,
        })
        // An instant button can fail before the press was confirmed.
        await acknowledged.catch(() => {})
        const errorEmbed = await genericErrorEmbed(interaction)
        if (interaction.deferred) {
            await interaction
                .editReply({ embeds: [errorEmbed] })
                .catch(() => {})
        } else if (!interaction.replied) {
            await interaction
                .followUp({ embeds: [errorEmbed], ephemeral: true })
                .catch(() => {})
        }
    }
}

/** The "something went wrong" embed, in the server's language when it can be read. */
async function genericErrorEmbed(interaction: ButtonInteraction) {
    const t = await translatorForInteraction(interaction).catch(() =>
        translatorFor('en'),
    )
    return createErrorEmbed(
        t('general.errors.title'),
        t('general.errors.generic'),
    )
}

async function routeButtonAction(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
    acknowledged: Promise<unknown>,
): Promise<void> {
    const { customId } = interaction

    switch (customId) {
        case MUSIC_BUTTON_IDS.PREVIOUS:
            return handlePrevious(interaction, queue)
        case MUSIC_BUTTON_IDS.PAUSE_RESUME:
            return handlePauseResume(interaction, queue, acknowledged)
        case MUSIC_BUTTON_IDS.SKIP:
            return handleSkip(interaction, queue, acknowledged)
        case MUSIC_BUTTON_IDS.SHUFFLE:
            return handleShuffle(interaction, queue)
        case MUSIC_BUTTON_IDS.LOOP:
            return handleLoop(interaction, queue)
        case MUSIC_BUTTON_IDS.STOP:
            return handleStop(interaction, queue, acknowledged)
        case MUSIC_BUTTON_IDS.CLEAR_QUEUE:
            return handleClearQueue(interaction, queue)
        case MUSIC_BUTTON_IDS.CLEAR_AUTOPLAY:
            return handleClearAutoplay(interaction, queue)
        case MUSIC_BUTTON_IDS.LIKE:
            return handleTrackFeedback(interaction, queue, 'like')
        case MUSIC_BUTTON_IDS.DISLIKE:
            return handleTrackFeedback(interaction, queue, 'dislike')
        case MUSIC_BUTTON_IDS.MORE_CONTROLS:
            return handleMoreControls(interaction, queue)
        case MUSIC_BUTTON_IDS.QUEUE:
            return handleShowQueue(interaction, queue)
        default:
            if (customId.startsWith(PLAY_NOW_BUTTON_PREFIX)) {
                return handlePlayNow(interaction, queue)
            }
            if (customId.startsWith(QUEUE_BUTTON_PREFIX)) {
                return handleQueuePage(interaction, queue)
            }
    }
}

/** Longest title echoed back in a thumbs reply. */
const THUMBS_TITLE_LIMIT = 200

/**
 * 👍/👎 on the now-playing message (#2658): stores the clicker's feedback for
 * the track playing now, the same rows `/recommendation feedback` writes.
 * Autoplay reads the votes of whoever queues the music, so the reply says so.
 */
async function handleTrackFeedback(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
    feedback: 'like' | 'dislike',
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    // The answer leaves on its own so it does not bury the panel: only the
    // clicker sees it, but it stacks up in their view.
    const reply = async (
        content: string,
        components: Array<ActionRowBuilder<ButtonBuilder> | null> = [],
    ) => {
        const message = await interaction.followUp({
            content,
            ephemeral: true,
            allowedMentions: { parse: [] },
            components: components.filter((row) => row !== null),
        })
        if (message) scheduleFollowUpCleanup(interaction, message)
    }

    const track = queue.currentTrack
    const trackKey = track
        ? recommendationFeedbackService.buildTrackKey(track.title, track.author)
        : ''
    // A title and author that normalize to nothing (empty, only symbols)
    // would make every such track share one "::" key.
    if (!track || trackKey === '::') {
        await reply(t('music.thumbs.noTrack'))
        return
    }

    const saved = await recommendationFeedbackService.setFeedback(
        queue.guild.id,
        interaction.user.id,
        interaction.user.username,
        trackKey,
        feedback,
    )
    if (!saved) {
        await reply(t('music.thumbs.failed'))
        return
    }

    // Track metadata is untrusted: keep it from breaking the reply's markdown.
    const title = escapeMarkdown(
        track.title.length > THUMBS_TITLE_LIMIT
            ? `${track.title.slice(0, THUMBS_TITLE_LIMIT - 1)}…`
            : track.title,
    )
    const text = t(
        feedback === 'like' ? 'music.thumbs.liked' : 'music.thumbs.disliked',
        { title },
    )
    // A 👍 is the good moment to ask for a top.gg vote, at most once a week
    // per member and only in this reply nobody else sees.
    const ask =
        feedback === 'like'
            ? await voteAskAfterLike(t, interaction.user.id, queue.guild.id)
            : null
    // Offer to turn the vote into one for the artist (/taste more|less).
    await reply(ask ? `${text}\n\n${ask.line}` : text, [
        buildTasteArtistRow(t, track.author, feedback),
        ...(ask ? [ask.row] : []),
    ])
}

/**
 * Redraws whatever was clicked after a state change. The panel is redrawn
 * whole (labels, next up, pause state); any other message gets its rows
 * rebuilt, and the panel follows a moment later.
 */
async function redrawAfterChange(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const panel = getSongInfoMessage(queue.guild.id)
    if (panel && interaction.message?.id === panel.messageId) {
        if (await refreshNowPlayingPanel(queue)) return
    } else {
        scheduleNowPlayingRefresh(queue)
    }
    await interaction.editReply({
        components: refreshMusicComponents(
            interaction.message?.components as never,
            queue,
            await translatorForInteraction(interaction),
            await panelLabelsForGuild(queue),
        ),
    })
}

/** "Queue" on the panel: the queue's first page, for the clicker only. */
async function handleShowQueue(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const { embed, components } = await createQueueEmbed(queue, undefined, 0, t)
    await interaction.followUp({
        embeds: [embed],
        components,
        ephemeral: true,
    })
}

/** "More" on the compact now-playing row: the full panel, for the clicker only. */
async function handleMoreControls(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    await interaction.followUp({
        content: t('music.messages.controlsTitle'),
        components: [
            createMusicControlButtons(queue, t),
            createMusicActionButtons(queue, t),
        ],
        ephemeral: true,
    })
}

async function handlePrevious(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    // history.back() throws on an empty history — tell the user what
    // happened instead of falling through to the generic error (#1191)
    if (!queue.history.previousTrack) {
        // A repeating queue never keeps a history: the song before is the
        // last one in the queue.
        if (await playRepeatQueuePrevious(queue)) {
            debugLog({ message: 'Previous track via button (repeating queue)' })
            return
        }
        const t = await translatorForInteraction(interaction)
        await interaction.followUp({
            content: t('music.buttons.noPrevious'),
            ephemeral: true,
        })
        return
    }
    await queue.history.back()
    debugLog({ message: 'Previous track via button' })
}

async function handlePauseResume(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
    acknowledged: Promise<unknown>,
): Promise<void> {
    const wasPaused = queue.node.isPaused()
    // Only a pause asks; resuming means the song was fine.
    const pausedAutoplay = wasPaused
        ? null
        : captureAutoplayTrack(queue.currentTrack)
    if (wasPaused) {
        queue.node.resume()
    } else {
        queue.node.pause()
    }
    // info, not debug: a session that sits paused for hours (Wiggler, 11/12)
    // could not be told apart from a stalled one.
    infoLog({
        message: wasPaused
            ? 'Playback resumed via button'
            : 'Playback paused via button',
        data: { guildId: queue.guild.id },
    })

    await acknowledged
    await redrawAfterChange(interaction, queue)
    await maybePromptAutoplayFeedback(interaction, pausedAutoplay)
}

async function handleSkip(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
    acknowledged: Promise<unknown>,
): Promise<void> {
    // Before the skip: afterwards currentTrack is the next song.
    const skippedAutoplay = captureAutoplayTrack(queue.currentTrack)
    queue.node.skip()
    debugLog({ message: 'Track skipped via button' })
    await acknowledged
    await maybePromptAutoplayFeedback(interaction, skippedAutoplay)
}

/** "Play now" on a queued song's /play reply, like `/play now:True`. */
async function handlePlayNow(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const track = await playQueuedNow(
        queue,
        interaction.customId.slice(PLAY_NOW_BUTTON_PREFIX.length),
    )
    // Either way the button has nothing left to do.
    if (!track) {
        await interaction.editReply({ components: [] })
        await interaction.followUp({
            content: t('music.buttons.playNowGone'),
            ephemeral: true,
        })
        return
    }
    await interaction.editReply({
        embeds: [
            buildPlayResponseEmbed(
                {
                    kind: 'nowPlaying',
                    track,
                    requestedBy: track.requestedBy ?? interaction.user,
                },
                t,
            ),
        ],
        components: [],
    })
    debugLog({ message: 'Queued track played now via button' })
}

async function handleShuffle(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    await shuffleQueue(queue)
    await redrawAfterChange(interaction, queue)
    debugLog({ message: 'Queue shuffled via button' })
}

const LOOP_MODE_KEYS: Record<number, string> = {
    [QueueRepeatMode.OFF]: 'music.buttons.loopModes.off',
    [QueueRepeatMode.TRACK]: 'music.buttons.loopModes.track',
    [QueueRepeatMode.QUEUE]: 'music.buttons.loopModes.queue',
    [QueueRepeatMode.AUTOPLAY]: 'music.buttons.loopModes.autoplay',
}

const LOOP_MODE_ORDER = [
    QueueRepeatMode.OFF,
    QueueRepeatMode.TRACK,
    QueueRepeatMode.QUEUE,
    QueueRepeatMode.AUTOPLAY,
]

async function handleLoop(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const currentIdx = LOOP_MODE_ORDER.indexOf(queue.repeatMode)
    const nextIdx = (currentIdx + 1) % LOOP_MODE_ORDER.length
    const newMode = LOOP_MODE_ORDER[nextIdx]
    queue.setRepeatMode(newMode)
    if (newMode === QueueRepeatMode.AUTOPLAY) resumeAutoplay(queue.guild.id)

    const panel = getSongInfoMessage(queue.guild.id)
    const onPanel = panel && interaction.message?.id === panel.messageId
    await redrawAfterChange(interaction, queue)
    // The panel's button names the mode now; elsewhere, say it.
    if (onPanel) return
    const t = await translatorForInteraction(interaction)
    const mode = t(LOOP_MODE_KEYS[newMode] ?? 'music.buttons.loopModes.off')
    await interaction.followUp({
        content: t('music.buttons.loopMode', { mode }),
        ephemeral: true,
    })
}

async function handleStop(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
    acknowledged: Promise<unknown>,
): Promise<void> {
    // Before queue.delete(): the track is gone afterwards.
    const stoppedAutoplay = captureAutoplayTrack(queue.currentTrack)
    // Same teardown as /stop: without it the watchdog finds the session's
    // snapshot and plays again 30 to 90 s later.
    await Promise.all([
        prepareIntentionalStop(queue.guild.id),
        clearStatusBeforeLeaving(queue),
    ])
    endSession(queue, queue.guild.id, 'stop')
    setReplenishSuppressed(queue.guild.id, 30_000)
    await acknowledged
    const t = await translatorForInteraction(interaction)
    await interaction.editReply({
        embeds: [
            createSuccessEmbed(
                t('music.commands.stop.title'),
                t('music.commands.stop.description'),
            ),
        ],
        components: [],
    })
    await clearNowPlayingButtons(interaction)
    debugLog({ message: 'Playback stopped via button' })
    await maybePromptAutoplayFeedback(interaction, stoppedAutoplay)
}

/**
 * Stop pressed anywhere but on the now-playing message itself (the "More"
 * panel, an older message) edits only that message, so the now-playing one
 * would keep buttons for a queue that is gone. Fetched from its own channel:
 * the queue may have moved since the clicked message was sent.
 */
async function clearNowPlayingButtons(
    interaction: ButtonInteraction,
): Promise<void> {
    const nowPlaying = interaction.guildId
        ? getSongInfoMessage(interaction.guildId)
        : undefined
    if (!nowPlaying || interaction.message?.id === nowPlaying.messageId) return
    try {
        const channel = await interaction.client.channels.fetch(
            nowPlaying.channelId,
        )
        if (!channel?.isTextBased()) return
        const message = await channel.messages.fetch(nowPlaying.messageId)
        await message.edit({ components: [] })
    } catch (error) {
        debugLog({
            message: 'Could not clear now-playing buttons after stop',
            error,
            data: { guildId: interaction.guildId },
        })
    }
}

async function handleClearQueue(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    invalidatePrewarm(queue)
    discardQueuedReplacements(queue)
    queue.tracks.clear()
    setReplenishSuppressed(queue.guild.id, 30_000)
    scheduleNowPlayingRefresh(queue)
    const t = await translatorForInteraction(interaction)
    await interaction.followUp({
        content: t('music.buttons.queueCleared'),
        ephemeral: true,
    })
    debugLog({ message: 'Queue cleared via button' })
}

async function handleClearAutoplay(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    turnAutoplayOff(queue)
    await redrawAfterChange(interaction, queue)
    const t = await translatorForInteraction(interaction)
    await interaction.followUp({
        content: t('music.buttons.autoplayOff'),
        ephemeral: true,
    })
    debugLog({ message: 'Autoplay cleared via button' })
}

async function handleQueuePage(
    interaction: ButtonInteraction,
    queue: NonNullQueue,
): Promise<void> {
    const pageMatch = interaction.customId.match(/queue_page_(\d+)/)
    if (!pageMatch?.[1]) return

    const page = parseInt(pageMatch[1], 10)
    const t = await translatorForInteraction(interaction)
    const { embed, components } = await createQueueEmbed(
        queue,
        undefined,
        page,
        t,
    )

    await interaction.editReply({
        embeds: [embed],
        components,
    })
    debugLog({ message: `Queue page: ${page}` })
}

async function handleLeaderboardPage(
    interaction: ButtonInteraction,
): Promise<void> {
    try {
        const pageMatch = interaction.customId.match(/leaderboard_page_(\d+)/)
        if (!pageMatch?.[1] || !interaction.guildId) return

        const page = parseInt(pageMatch[1], 10)
        const entries = await levelService.getLeaderboard(
            interaction.guildId,
            50,
        )

        if (entries.length === 0) {
            await interaction.editReply({
                embeds: [
                    createErrorEmbed('Leaderboard', 'No XP recorded yet.'),
                ],
                components: [],
            })
            return
        }

        const listItems = entries.map(
            (e: { userId: string; level: number; xp: number }, i: number) => ({
                name: `#${i + 1}`,
                value: `<@${e.userId}> — Level ${e.level} (${e.xp} XP)`,
            }),
        )

        const itemsPerPage = 5
        const totalPages = Math.ceil(listItems.length / itemsPerPage)

        const embed = buildListPageEmbed(listItems, page + 1, {
            title: 'XP Leaderboard',
            itemsPerPage,
        })

        const components = []
        // The leaderboard is English-only for now: its page buttons too.
        const paginationRow = createLeaderboardPaginationButtons(
            page,
            totalPages,
            translatorFor('en'),
        )
        if (paginationRow) {
            components.push(paginationRow)
        }

        await interaction.editReply({
            embeds: [embed],
            components,
        })
        debugLog({ message: `Leaderboard page: ${page}` })
    } catch (error) {
        errorLog({
            message: 'Error handling leaderboard page interaction',
            error,
        })
        await interaction
            .followUp({
                embeds: [await genericErrorEmbed(interaction)],
                ephemeral: true,
            })
            .catch(() => {})
    }
}
