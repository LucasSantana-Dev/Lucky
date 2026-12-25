import { recordGuildLeaveContext } from '../services/guildLeaveContext'
import { isStandby } from '../services/handover/handoverState'
import {
    isGuildHandoverInFlight,
    shouldHandleGuildInteraction,
} from '../services/handover/guildHandoverState'
import {
    endSession,
    forgetGuildSessionEnds,
} from '../services/musicManagement/sessionEndReason'
import { suggestTracks } from './trackSuggestions'
import { withLowSpotifyPriority } from '@lucky/shared/utils/spotify/spotifyGate'
import {
    Events,
    ChannelType,
    type Client,
    type Guild,
    type Interaction,
    type ButtonInteraction,
    type ChatInputCommandInteraction,
    type MessageComponentInteraction,
    type RepliableInteraction,
} from 'discord.js'
import type { CustomClient } from '../types'
import {
    errorLog,
    infoLog,
    debugLog,
    telemetryLog,
    captureException,
    runWithLogContext,
    withSentryRequestScope,
    searchSpotifyAlbums,
} from '@lucky/shared/utils'
import {
    isExpiredInteractionError,
    recordExpiredInteraction,
} from '../utils/general/expiredInteraction'
import { interactionReply } from '../utils/general/interactionReply'
import { translatedUserFriendlyError } from '../utils/general/friendlyError'
import { mintCorrelationId } from '@lucky/shared/utils/support/correlationId'
import { handleMessageCreate } from './messageHandler'
import { whenManagementSuiteRead } from '../config/managementSuite'
import { handleMemberEvents } from './memberHandler'
import { handleAuditEvents } from './auditHandler'
import { handleReactionEvents } from './reactionHandler'
import { scheduledEventNotificationService } from '../services/ScheduledEventNotificationService'
import { handleMusicButtonInteraction } from './musicButtonHandler'
import {
    handleSessionResumeButton,
    SESSION_RESUME_BUTTON_ID,
} from './player/sessionResume'
import {
    AUTOPLAY_FEEDBACK_BUTTON_PREFIX,
    handleAutoplayFeedbackButton,
} from '../services/musicRecommendation/autoplayFeedbackPrompt'
import {
    createOnboardingStationRow,
    handleOnboardingStationButton,
    ONBOARDING_STATION_BUTTON_PREFIX,
} from './onboardingStation'
import { translatorForInteraction } from '../i18n/translatorForInteraction'
import { buildOnboardingEmbed } from './onboardingEmbed'
import {
    handleIdeaVoteButton,
    IDEA_VOTE_BUTTON_PREFIX,
} from '../services/ideaVote/ideaVote'
import {
    ensureIdeaPanel,
    handleIdeaFormButton,
    IDEA_FORM_BUTTON_ID,
} from '../services/ideaVote/ideaForm'
import { findOnboardingChannel } from './onboardingChannel'
import { setupPendingPlayOnVoiceJoin } from '../services/onboarding/playOnVoiceJoin'
import { handlePortraitShareButton } from '../functions/music/portraitShareButton'
import { PORTRAIT_SHARE_BUTTON_ID } from '../functions/music/commands/portrait'
import {
    handleYearMineButton,
    handleYearMineShareButton,
    RECAP_YEAR_MINE_BUTTON_ID,
    isYearMineShareId,
} from '../functions/music/recapYearMine'
import {
    SERVER_PLAYLIST_BUTTON_ID,
    SERVER_PLAYLIST_SHUFFLE_BUTTON_ID,
    setupServerPlaylistOffer,
} from '../services/serverPlaylist/serverPlaylistOffer'
import { handleServerPlaylistButton } from '../functions/music/serverPlaylistButton'
import { handleChristmasMixButton } from '../functions/music/christmasMixButton'
import { CHRISTMAS_MIX_BUTTON_PREFIX } from '../services/christmasMix/christmasMix'
import { serverPlaylistChoice } from '../functions/music/commands/play/serverPlaylistPlay'
import {
    djChoice,
    playModeChoices,
    withModeChoices,
} from '../functions/music/commands/play/playModes'
import { executeCommand, executeContextMenu } from './commandsHandler'
import { recordCommandEvent } from '../utils/monitoring/recordCommandEvent'
import {
    QUEUE_BUTTON_PREFIX,
    LEADERBOARD_BUTTON_PREFIX,
} from '../types/musicButtons'
import { classifyOutcome } from '../utils/monitoring/commandOutcome'
import {
    handleHelpCategorySelect,
    HELP_CATEGORY_SELECT_ID,
} from '../functions/general/commands/help'
import {
    reactionRolesService,
    recordActivationEvent,
} from '@lucky/shared/services'
import { syncAllGuildFollowerRoles } from '../twitch/followerRoleSync'
import { namedSessionService } from '../services/musicManagement/namedSessions'
import { findLikedTracks } from '../services/likedTracks'
import { suggestTasteArtists } from '../services/musicTaste/tasteProfile'
import {
    handleTasteArtistButton,
    TASTE_ARTIST_BUTTON_PREFIX,
} from '../services/musicTaste/tasteArtistButtons'
import { cleanupGuildState } from './player/nowPlayingDisplay'
import { clearAutoplayGuildState } from '../services/musicRecommendation/autoplay/replenisher'
import {
    recordGuildJoin,
    recordGuildLeave,
    syncGuildsOnReady,
} from '../services/guildMembershipService'
import {
    guildJoinsTotal,
    guildLeavesTotal,
} from '../utils/monitoring/prometheus'
import { startBatchJobWorker } from '../workers/batchJobWorker'
import {
    handleFeedbackModalSubmit,
    handleFeedbackReportButton,
} from './feedbackButtonHandler'
import {
    DORMANT_DM_BUTTON_PREFIX,
    handleDormantDmButton,
} from '../services/dormantDm/dormantDm'
import {
    REMOVAL_SURVEY_SELECT_PREFIX,
    handleRemovalSurveySelect,
    sendRemovalSurvey,
} from '../services/removalSurvey/removalSurvey'
import {
    ensureHelpPanel,
    handleHelpRequestButton,
    HELP_REQUEST_BUTTON_ID,
} from '../services/supportInbox'
import {
    FEEDBACK_MODAL_PREFIX,
    FEEDBACK_REPORT_BUTTON_PREFIX,
} from '../services/feedbackService'
import {
    FEEDBACK_FIXED_BUTTON_PREFIX,
    handleFeedbackFixedButton,
    notifyFixedFeedbackAuthors,
} from '../services/feedbackFixNotice'
import { postReleaseUpdate } from '../services/updatesChannel/updatesChannel'
import {
    handleReminderStopButton,
    REMINDER_STOP_BUTTON_PREFIX,
} from '../functions/general/reminderStopButton'
import {
    handleRecapOffButton,
    RECAP_OFF_BUTTON_ID,
} from '../functions/music/recapOffButton'
import {
    handleRecapMixButton,
    RECAP_MIX_BUTTON_ID,
    RECAP_MIX_CANCEL_BUTTON_ID,
    handleRecapMixCancelButton,
    setupArmedMixOnVoiceJoin,
} from '../functions/music/recapMixButton'
import {
    handleYearHowButton,
    RECAP_YEAR_HOW_BUTTON_ID,
    RECAP_YEAR_MIX_BUTTON_ID,
} from '../services/recap/recapYear'
import { noteReplyActivity } from './player/replyCleanup'
import { startYtDlpBreakerGrace } from './player/ytdlpBlockBreaker'

function handleClientReady(client: Client): void {
    // A standby bot registers its events only when it takes over, after
    // the gateway's ready already fired (deploy handover): run the ready
    // work at once then.
    if (client.isReady()) {
        runReadyTasks(client)
        return
    }
    client.once('clientReady', () => runReadyTasks(client))
}

function runReadyTasks(client: Client): void {
    infoLog({ message: `Logged in as ${client.user?.tag}!` })
    // Startup restores make the first stream starts slow for host reasons.
    startYtDlpBreakerGrace()
    debugLog({
        message: `Bot is ready with ${(client as CustomClient).commands.size} commands loaded`,
    })
    syncGuildsOnReady(client).catch((error) => {
        errorLog({
            message: 'guildMembershipService: on-ready sync failed',
            error,
        })
    })
    // "Ask for help" panel pinned in the support server's help channel.
    void ensureHelpPanel(client)
    // "Suggest an idea" post pinned at the top of the ideas forum.
    void ensureIdeaPanel(client)
    // Tells feedback authors who opted in that their report's fix shipped,
    // once per report, on the first boot of the release carrying it.
    notifyFixedFeedbackAuthors(client).catch((error) => {
        errorLog({
            message: 'feedback fix notice: on-ready run failed',
            error,
        })
    })
    // Product update for this release in the support server's
    // announcements channel, published to every server that follows it.
    void postReleaseUpdate(client)
    // Server management tools (being retired): batch jobs and the Twitch
    // follower role sync only run while MANAGEMENT_SUITE is on. The flag is
    // read at ready too (clientHandler/service.ts), so wait for it.
    void whenManagementSuiteRead().then((managementOn) => {
        if (!managementOn) return
        startBatchJobWorker().catch((error) => {
            errorLog({
                message: 'Failed to start batch job worker',
                error,
            })
        })
        setInterval(
            () => {
                syncAllGuildFollowerRoles(client).catch((error) => {
                    errorLog({
                        message: 'Periodic followerRoleSync failed',
                        error,
                    })
                })
            },
            60 * 60 * 1000,
        )
    })
}

// Short, bounded reason for the funnel: Discord's missing-permission codes get
// a name, anything else is the error class.
function activationFailureReason(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code
    if (code === 50013 || code === 50001) return 'missing_permissions'
    return error instanceof Error ? error.name : 'send_failed'
}

async function sendOnboardingMessage(guild: Guild): Promise<void> {
    const channel = findOnboardingChannel(guild)
    if (!channel || channel.type !== ChannelType.GuildText) {
        // No channel the bot can post to — skip silently, never throw. #2471:
        // this used to be invisible; now it's a countable delivery outcome.
        telemetryLog('onboarding', {
            guildId: guild.id,
            delivered: false,
            reason: 'no_postable_channel',
        })
        void recordActivationEvent(
            guild.id,
            'onboarding_failed',
            'no_postable_channel',
        ).catch(() => undefined)
        return
    }
    const t = await translatorForInteraction({ guildId: guild.id, guild })
    try {
        await channel.send({
            embeds: [buildOnboardingEmbed(t)],
            components: [await createOnboardingStationRow(guild)],
        })
        telemetryLog('onboarding', {
            guildId: guild.id,
            delivered: true,
            reason: 'ok',
        })
        void recordActivationEvent(guild.id, 'onboarding_delivered').catch(
            () => undefined,
        )
    } catch (error) {
        telemetryLog('onboarding', {
            guildId: guild.id,
            delivered: false,
            reason: 'send_failed',
        })
        void recordActivationEvent(
            guild.id,
            'onboarding_failed',
            activationFailureReason(error),
        ).catch(() => undefined)
        throw error
    }
}

function handleGuildCreate(client: Client): void {
    client.on(Events.GuildCreate, (guild) => {
        const totalGuilds = client.guilds.cache.size
        infoLog({
            message: 'Guild joined',
            data: {
                guildId: guild.id,
                guildName: guild.name,
                memberCount: guild.memberCount,
                preferredLocale: guild.preferredLocale,
                totalGuilds,
            },
        })
        guildJoinsTotal.inc()
        recordGuildJoin(guild).catch((error) => {
            errorLog({
                message: 'Error recording guild join',
                error,
            })
        })
        sendOnboardingMessage(guild).catch((error) => {
            errorLog({
                message: 'Error sending onboarding message',
                error,
            })
        })
    })
}

async function handleCommandNotFound(
    interaction: ChatInputCommandInteraction,
    startedAt: number,
): Promise<void> {
    infoLog({
        message: `Command ${interaction.commandName} not found`,
    })
    // Unknown slash commands never reach executeCommand, so record them here.
    recordCommandEvent({
        interaction,
        kind: 'slash',
        outcome: 'user_error',
        startedAt,
        known: false,
    })
    if (!interaction.replied && !interaction.deferred) {
        await interactionReply({
            interaction,
            content: {
                content: 'This command is not available.',
                ephemeral: true,
            },
        })
    }
}

async function handleCommandExecution(
    client: Client,
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    const startedAt = Date.now()
    const command = (client as CustomClient).commands.get(
        interaction.commandName,
    )
    if (!command) {
        await handleCommandNotFound(interaction, startedAt)
        return
    }

    // Delegate to the same guard executeContextMenu already goes through
    // (commandsHandler.ts): spam-cooldown alerting, feature-toggle gating,
    // bot-permission enforcement, and monitoring/telemetry. Slash commands
    // used to call command.execute() directly here, bypassing all of it (#2483).
    await executeCommand({
        client: client as CustomClient,
        interaction,
    })
}

async function handleInteractionError(
    error: unknown,
    interaction: RepliableInteraction,
): Promise<void> {
    errorLog({ message: 'Error handling interaction:', error })
    if (error instanceof Error) {
        // Command interactions carry commandName; components/modals (e.g. the
        // help category select) carry customId instead; don't blindly
        // read commandName or telemetry logs undefined for those.
        const label =
            (interaction as { commandName?: string }).commandName ??
            (interaction as { customId?: string }).customId
        captureException(error, {
            command: label,
            guildId: interaction.guildId ?? undefined,
            userId: interaction.user?.id,
        })
    }

    // Safely create user-friendly error; fall back if transformation fails
    let userFriendlyError: string
    try {
        userFriendlyError = translatedUserFriendlyError(
            error,
            await translatorForInteraction(interaction),
        )
    } catch (sanitizationError) {
        errorLog({
            message: 'Failed to create user-friendly error',
            error: sanitizationError,
        })
        userFriendlyError =
            'An unexpected error occurred. Please try again later.'
    }

    await interactionReply({
        interaction,
        content: {
            content: userFriendlyError,
            ephemeral: true,
        },
    })
}

// Autocomplete fires on every keystroke; a short memory keeps the same text
// from being sent to Spotify again.
type AlbumSuggestions = Awaited<ReturnType<typeof searchSpotifyAlbums>>
const ALBUM_SUGGESTION_CACHE_TTL_MS = 60_000
const ALBUM_SUGGESTION_CACHE_MAX = 200
const albumSuggestionCache = new Map<
    string,
    { albums: AlbumSuggestions; expiresAt: number }
>()

async function handleAutocomplete(interaction: Interaction): Promise<void> {
    try {
        if (!interaction.isAutocomplete()) return
        if (!interaction.guildId) {
            await interaction.respond([])
            return
        }

        const command = interaction.commandName
        const subcommand = interaction.options.getSubcommand(false)
        const focusedOption = interaction.options.getFocused(true)

        if (
            command === 'session' &&
            (subcommand === 'restore' || subcommand === 'delete') &&
            focusedOption.name === 'name'
        ) {
            const sessions = await namedSessionService.list(interaction.guildId)
            const choices = sessions
                .map((s) => ({ name: s.name, value: s.name }))
                .slice(0, 25)

            await interaction.respond(choices)
            return
        }

        if (
            command === 'liked' &&
            subcommand === 'remove' &&
            focusedOption.name === 'song'
        ) {
            const liked = await findLikedTracks(
                interaction.user.id,
                focusedOption.value,
                25,
            )
            await interaction.respond(
                liked.map((track) => ({
                    name: `${track.title}, ${track.author}`.slice(0, 100),
                    value: track.id,
                })),
            )
            return
        }

        if (command === 'taste' && focusedOption.name === 'artist') {
            await interaction.respond(
                await suggestTasteArtists(
                    interaction.guildId,
                    interaction.user.id,
                    subcommand === 'remove' ? 'remove' : 'add',
                    focusedOption.value,
                ),
            )
            return
        }

        if (command === 'album' && focusedOption.name === 'query') {
            const typed = focusedOption.value.trim()
            // A pasted URL already names the album; one letter is too vague.
            if (typed.length < 2 || /^https?:\/\//i.test(typed)) {
                await interaction.respond([])
                return
            }
            const artist = interaction.options.getString('artist')
            // Discord drops an autocomplete answer after 3 seconds, so a slow
            // lookup answers with nothing instead of failing the interaction.
            const search = artist ? `${typed} ${artist}` : typed
            const cacheKey = search.toLowerCase().replace(/\s+/g, ' ')
            const cached = albumSuggestionCache.get(cacheKey)
            let albums: AlbumSuggestions
            if (cached && cached.expiresAt > Date.now()) {
                albums = cached.albums
            } else {
                let timer: NodeJS.Timeout | undefined
                albums = await Promise.race([
                    withLowSpotifyPriority(() =>
                        searchSpotifyAlbums(search, 10),
                    ),
                    new Promise<[]>((resolve) => {
                        timer = setTimeout(() => resolve([]), 2500)
                    }),
                ]).finally(() => clearTimeout(timer))
                // An empty answer may be a timeout or a failed lookup, so it
                // is asked again next time.
                if (albums.length > 0) {
                    albumSuggestionCache.delete(cacheKey)
                    if (
                        albumSuggestionCache.size >= ALBUM_SUGGESTION_CACHE_MAX
                    ) {
                        const oldest = albumSuggestionCache.keys().next().value
                        if (oldest !== undefined) {
                            albumSuggestionCache.delete(oldest)
                        }
                    }
                    albumSuggestionCache.set(cacheKey, {
                        albums,
                        expiresAt: Date.now() + ALBUM_SUGGESTION_CACHE_TTL_MS,
                    })
                }
            }
            // The value is the album URL, which /album plays as is.
            await interaction.respond(
                albums.map((album) => ({
                    name: `${album.name}, ${album.artist}`.slice(0, 100),
                    value: album.url,
                })),
            )
            return
        }

        // /play and /search share the same track suggestions: a pick sends the
        // exact Spotify link, and typing past them still searches the text.
        if (
            (command === 'search' || command === 'play') &&
            focusedOption.name === 'query'
        ) {
            // A YouTube or SoundCloud provider pick means a search there.
            if (
                command !== 'play' ||
                interaction.options.getString('provider')
            ) {
                await interaction.respond(
                    (await suggestTracks(focusedOption.value)).slice(0, 25),
                )
                return
            }
            // /play also offers ways to start without naming a song: the DJ
            // mix, the server playlist, only one artist or genre.
            const typed = focusedOption.value
            const t = await translatorForInteraction(interaction)
            const modes = await playModeChoices(typed, t)
            if (modes) {
                await interaction.respond(modes)
                return
            }
            const [playlist, tracks] = await Promise.all([
                serverPlaylistChoice(interaction.guildId, typed, t),
                suggestTracks(typed),
            ])
            await interaction.respond(
                [
                    ...djChoice(typed, t),
                    ...playlist,
                    ...withModeChoices(typed, tracks, t),
                ].slice(0, 25),
            )
            return
        }

        await interaction.respond([])
    } catch (error) {
        // Discord drops suggestions after 3 seconds and the person just keeps
        // typing, so an expired answer is counted, not reported as an error.
        if (interaction.isAutocomplete() && isExpiredInteractionError(error)) {
            recordExpiredInteraction(
                `${interaction.commandName}:autocomplete`,
                interaction.guildId,
            )
            return
        }
        errorLog({ message: 'Error handling autocomplete:', error })
    }
}

function handleInteractionCreate(
    client: Client,
    interaction: Interaction,
): Promise<void> {
    // One scope per interaction, established at the funnel every interaction goes
    // through.
    //
    // This settles three loose ends at once: Sentry learns WHO was affected (issues read
    // `Users: 0`), logs gain `correlationId` and `guildId` without anyone threading them
    // by hand, and the isolated scope keeps one user's id from leaking into another
    // user's error in a process that serves many guilds at once.
    //
    // `runWithLogContext` already existed and had never been called by anyone: the
    // AsyncLocalStorage was ready and idle.
    const correlationId = mintCorrelationId()
    return withSentryRequestScope(
        {
            userId: interaction.user?.id,
            guildId: interaction.guildId ?? undefined,
            correlationId,
        },
        () =>
            runWithLogContext(
                {
                    correlationId,
                    guildId: interaction.guildId ?? undefined,
                    userId: interaction.user?.id,
                },
                () => runInteraction(client, interaction),
            ),
    )
}

// Bounded `command` labels for component events. The Prometheus metric carries
// this as a label, so it is always a fixed family, never the raw customId.
// `/vaga` preview buttons are owned by that command's own collector.
const VAGA_BUTTON_PREFIX = 'vaga_'
const COMPONENT_FAMILY_HELP = 'help_category_select'

function buttonFamily(id: string): string | null {
    if (
        id.startsWith('music_') ||
        id.startsWith(QUEUE_BUTTON_PREFIX) ||
        id.startsWith(LEADERBOARD_BUTTON_PREFIX)
    ) {
        return 'music_button'
    }
    if (id.startsWith(AUTOPLAY_FEEDBACK_BUTTON_PREFIX)) {
        return 'autoplay_feedback_button'
    }
    if (id.startsWith(ONBOARDING_STATION_BUTTON_PREFIX)) {
        return 'onboarding_station_button'
    }
    if (id.startsWith(TASTE_ARTIST_BUTTON_PREFIX)) {
        return 'taste_artist_button'
    }
    if (id.startsWith(IDEA_VOTE_BUTTON_PREFIX)) return 'idea_vote_button'
    // Handled by that command's own collector, which is not an event here.
    if (id.startsWith(VAGA_BUTTON_PREFIX) || id.startsWith('batch_'))
        return null
    if (id.startsWith(FEEDBACK_REPORT_BUTTON_PREFIX)) {
        return 'feedback_report_button'
    }
    if (id.startsWith(FEEDBACK_FIXED_BUTTON_PREFIX)) {
        return 'feedback_fixed_button'
    }
    if (id.startsWith(REMINDER_STOP_BUTTON_PREFIX)) {
        return 'reminder_stop_button'
    }
    if (id.startsWith(DORMANT_DM_BUTTON_PREFIX)) return 'dormant_dm_button'
    if (id === HELP_REQUEST_BUTTON_ID) return 'help_request_button'
    if (id === IDEA_FORM_BUTTON_ID) return 'idea_form_button'
    if (id === SESSION_RESUME_BUTTON_ID) return 'session_resume_button'
    if (id === RECAP_OFF_BUTTON_ID) return 'recap_off_button'
    if (id === RECAP_MIX_BUTTON_ID) return 'recap_mix_button'
    if (id === RECAP_MIX_CANCEL_BUTTON_ID) return 'recap_mix_cancel_button'
    if (
        id === SERVER_PLAYLIST_BUTTON_ID ||
        id === SERVER_PLAYLIST_SHUFFLE_BUTTON_ID
    ) {
        return 'server_playlist_button'
    }
    if (id.startsWith(CHRISTMAS_MIX_BUTTON_PREFIX)) {
        return 'christmas_mix_button'
    }
    if (id === RECAP_YEAR_MIX_BUTTON_ID) return 'recap_year_mix_button'
    if (id === RECAP_YEAR_HOW_BUTTON_ID) return 'recap_year_how_button'
    if (id === RECAP_YEAR_MINE_BUTTON_ID) return 'recap_year_mine_button'
    if (isYearMineShareId(id)) return 'recap_year_mine_share_button'
    if (id === PORTRAIT_SHARE_BUTTON_ID) return 'portrait_share_button'
    return 'reaction_role_button'
}

/**
 * Runs a component handler and records exactly one event. The error is
 * rethrown untouched so runInteraction's catch still replies as before, and
 * recording sits outside the handler try so a recorder bug cannot change the
 * interaction outcome.
 */
async function runRecordedComponent(
    interaction: MessageComponentInteraction,
    family: string | null,
    handler: () => Promise<unknown>,
): Promise<void> {
    const startedAt = Date.now()
    let signal: { error?: unknown } = {}
    let handled = true
    try {
        // A handler that resolves `false` did not own this interaction (the
        // reaction-role fallthrough), so no event is recorded for it.
        handled = (await handler()) !== false
    } catch (error) {
        signal = { error }
        throw error
    } finally {
        if (family && handled)
            recordComponentEvent(interaction, family, startedAt, signal)
    }
}

function recordComponentEvent(
    interaction: MessageComponentInteraction,
    family: string,
    startedAt: number,
    signal: { error?: unknown },
): void {
    try {
        const { outcome, errorClass } = classifyOutcome(signal)
        recordCommandEvent({
            interaction,
            kind: 'component',
            outcome,
            startedAt,
            known: true,
            commandName: family,
            errorClass,
        })
    } catch (recordError) {
        errorLog({
            message: 'Error recording component event:',
            error: recordError,
        })
    }
}

async function dispatchButtonInteraction(
    interaction: ButtonInteraction,
): Promise<void> {
    await runRecordedComponent(
        interaction,
        buttonFamily(interaction.customId),
        () => routeButtonInteraction(interaction),
    )
}

async function routeButtonInteraction(
    interaction: ButtonInteraction,
): Promise<unknown> {
    const id = interaction.customId
    if (
        id.startsWith('music_') ||
        id.startsWith(QUEUE_BUTTON_PREFIX) ||
        id.startsWith(LEADERBOARD_BUTTON_PREFIX)
    ) {
        await handleMusicButtonInteraction(interaction)
        return
    }
    // Answer to the "did that autoplay song fit you?" prompt. Not a music_
    // button: it must work after /stop, with no queue and no voice channel.
    if (id.startsWith(AUTOPLAY_FEEDBACK_BUTTON_PREFIX)) {
        await handleAutoplayFeedbackButton(interaction)
        return
    }
    if (id.startsWith(ONBOARDING_STATION_BUTTON_PREFIX)) {
        await handleOnboardingStationButton(interaction)
        return
    }
    // "More of / Less of {artist}" on the 👍/👎 reply. Works with no queue.
    if (id.startsWith(TASTE_ARTIST_BUTTON_PREFIX)) {
        await handleTasteArtistButton(interaction)
        return
    }
    // "💡 {idea}" on the weekly recap: a vote for a support server idea.
    if (id.startsWith(IDEA_VOTE_BUTTON_PREFIX)) {
        await handleIdeaVoteButton(interaction)
        return
    }
    // `/vaga` preview buttons are handled by that command's own
    // awaitMessageComponent collector — don't route them to the
    // reaction-role handler (would double-ack the interaction).
    if (id.startsWith(VAGA_BUTTON_PREFIX)) {
        return
    }
    // "Report this" button on a command-error reply (#2477) — see
    // commandsHandler.ts's replyExecutionError.
    if (id.startsWith(FEEDBACK_REPORT_BUTTON_PREFIX)) {
        await handleFeedbackReportButton(interaction)
        return
    }
    // "Mark fixed" on a report in the private feedback channel.
    if (id.startsWith(FEEDBACK_FIXED_BUTTON_PREFIX)) {
        await handleFeedbackFixedButton(interaction)
        return
    }
    // "Stop this reminder" button on a recurring reminder (#2619).
    if (id.startsWith(REMINDER_STOP_BUTTON_PREFIX)) {
        await handleReminderStopButton(interaction)
        return
    }
    // The one-time DM to a quiet guild's top requester (dormantDm.ts).
    if (id.startsWith(DORMANT_DM_BUTTON_PREFIX)) {
        await handleDormantDmButton(interaction)
        return
    }
    // "Suggest an idea" on the ideas forum panel and on the weekly recap.
    if (id === IDEA_FORM_BUTTON_ID) {
        await handleIdeaFormButton(interaction)
        return
    }
    // "Ask for help" on the panel pinned in the support server's help channel.
    if (id === HELP_REQUEST_BUTTON_ID) {
        await handleHelpRequestButton(interaction)
        return
    }
    // "Continue where you left off" after the channel emptied.
    if (id === SESSION_RESUME_BUTTON_ID) {
        await handleSessionResumeButton(interaction)
        return
    }
    // "Turn off weekly recap" button on every recap (#2738).
    if (id === RECAP_OFF_BUTTON_ID) {
        await handleRecapOffButton(interaction)
        return
    }
    // "Play this week's mix" button on every recap (#2739).
    if (id === RECAP_MIX_BUTTON_ID) {
        await handleRecapMixButton(interaction)
        return
    }
    // "Cancel" on the private note of a mix armed outside voice.
    if (id === RECAP_MIX_CANCEL_BUTTON_ID) {
        await handleRecapMixCancelButton(interaction)
        return
    }
    // "Share in the channel" on the private /portrait card.
    if (id === PORTRAIT_SHARE_BUTTON_ID) {
        await handlePortraitShareButton(interaction)
        return
    }
    // "Play the server playlist" on the offer posted when someone joins voice.
    if (
        id === SERVER_PLAYLIST_BUTTON_ID ||
        id === SERVER_PLAYLIST_SHUFFLE_BUTTON_ID
    ) {
        await handleServerPlaylistButton(interaction)
        return
    }
    // "Play the mix" on the Christmas card.
    if (id.startsWith(CHRISTMAS_MIX_BUTTON_PREFIX)) {
        await handleChristmasMixButton(interaction)
        return
    }
    // "Play the year's mix" on the yearly retrospective.
    if (id === RECAP_YEAR_MIX_BUTTON_ID) {
        await handleRecapMixButton(interaction, 'year')
        return
    }
    // "My retrospective" on the yearly post and its share button.
    if (id === RECAP_YEAR_MINE_BUTTON_ID) {
        await handleYearMineButton(interaction)
        return
    }
    if (isYearMineShareId(id)) {
        await handleYearMineShareButton(interaction)
        return
    }
    if (id === RECAP_YEAR_HOW_BUTTON_ID) {
        await handleYearHowButton(
            interaction,
            await translatorForInteraction(interaction),
        )
        return
    }
    return reactionRolesService.handleButtonInteraction(interaction)
}

async function runInteraction(
    client: Client,
    interaction: Interaction,
): Promise<void> {
    try {
        if (interaction.isAutocomplete()) {
            await handleAutocomplete(interaction)
            return
        }

        // A button or menu used on a music reply keeps that reply around.
        if (interaction.isButton() || interaction.isStringSelectMenu()) {
            noteReplyActivity(interaction.message.id)
        }

        if (interaction.isButton()) {
            await dispatchButtonInteraction(interaction)
            return
        }

        // Submit of the /feedback and "Report this" modal. Routed here and
        // not through a collector, so a slow writer or a restart in between
        // does not lose the report.
        if (
            interaction.isModalSubmit() &&
            interaction.customId.startsWith(FEEDBACK_MODAL_PREFIX)
        ) {
            await handleFeedbackModalSubmit(interaction)
            return
        }

        if (interaction.isMessageContextMenuCommand()) {
            await executeContextMenu({
                interaction,
                client: client as CustomClient,
            })
            return
        }

        // "Why did you remove Lucky?" menu on the DM to the owner.
        if (
            interaction.isStringSelectMenu() &&
            interaction.customId.startsWith(REMOVAL_SURVEY_SELECT_PREFIX)
        ) {
            await handleRemovalSurveySelect(interaction)
            return
        }

        if (
            interaction.isStringSelectMenu() &&
            interaction.customId === HELP_CATEGORY_SELECT_ID
        ) {
            await runRecordedComponent(interaction, COMPONENT_FAMILY_HELP, () =>
                handleHelpCategorySelect(interaction, client as CustomClient),
            )
            return
        }

        if (!interaction.isChatInputCommand()) return
        await handleCommandExecution(
            client,
            interaction as ChatInputCommandInteraction,
        )
    } catch (error) {
        if (!interaction.isAutocomplete()) {
            await handleInteractionError(
                error,
                interaction as RepliableInteraction,
            )
        }
    }
}

function handleError(client: Client): void {
    client.on(Events.Error, (error) => {
        errorLog({ message: 'Discord client error:', error })
    })
}

function handleWarn(client: Client): void {
    client.on(Events.Warn, (warning) => {
        infoLog({ message: 'Discord client warning:', data: warning })
    })
}

function handleDebug(client: Client): void {
    client.on(Events.Debug, (debug) => {
        debugLog({ message: 'Discord client debug:', data: debug })
    })
}

function handleGuildDelete(client: Client): void {
    client.on(Events.GuildDelete, async (guild) => {
        const totalGuilds = client.guilds.cache.size
        // available === false means a Discord outage, not a real leave:
        // log it apart so leave counts in Sentry stay real.
        const unavailable = guild.available === false
        infoLog({
            message: unavailable ? 'Guild unavailable' : 'Guild left',
            data: {
                guildId: guild.id,
                guildName: guild.name,
                memberCount: guild.memberCount,
                preferredLocale: guild.preferredLocale,
                totalGuilds,
            },
        })
        // Keep metrics, DB state and in-memory caches untouched.
        if (unavailable) return
        guildLeavesTotal.inc()
        // Ask the owner why, without holding up the leave bookkeeping (a DM
        // and a few queries). Never throws.
        void sendRemovalSurvey(client, guild)
        await recordGuildLeave(guild.id, guild.name).catch((error) => {
            errorLog({
                message: 'Error recording guild leave',
                error,
            })
        })
        await recordGuildLeaveContext(guild).catch((error: unknown) => {
            errorLog({ message: 'Error recording guild leave context', error })
        })
        // A removed bot keeps no voice there: without this the queue lives on
        // (prewarm, autoplay, "Active music session" with stale listeners).
        try {
            const queue = (client as CustomClient).player?.nodes.get(guild.id)
            if (queue) endSession(queue, guild.id, 'disconnected')
        } catch (error) {
            errorLog({ message: 'Error ending session on guild delete', error })
        }
        try {
            const duplicateDetection =
                (await import('../utils/music/duplicateDetection/index.js')) as {
                    clearHistory: (guildId: string) => void
                    clearAllGuildCaches: (guildId: string) => void
                }
            duplicateDetection.clearHistory(guild.id)
            duplicateDetection.clearAllGuildCaches(guild.id)
            void clearAutoplayGuildState(guild.id)
            cleanupGuildState(guild.id)
        } catch (err) {
            errorLog({
                message: 'Error clearing history on guild delete:',
                error: err,
            })
        } finally {
            forgetGuildSessionEnds(guild.id)
        }
    })
}

function handleChannelDelete(client: Client): void {
    client.on(Events.ChannelDelete, (channel) => {
        try {
            if (channel.isDMBased()) return
            cleanupGuildState(channel.guildId)
        } catch (err) {
            errorLog({
                message: 'Error clearing state on channel delete:',
                error: err,
            })
        }
    })
}

function handleGuildScheduledEventCreate(client: Client): void {
    client.on(Events.GuildScheduledEventCreate, (event) => {
        scheduledEventNotificationService
            .notifyScheduledEvent(event, client)
            .catch((error: unknown) => {
                errorLog({
                    message: 'Error handling guild scheduled event create:',
                    error,
                })
            })
    })
}

/** "Moving to the new version, try again in a few seconds", only to its author. */
export async function replyGuildMoving(
    interaction: Interaction,
): Promise<void> {
    try {
        if (interaction.isAutocomplete()) {
            await interaction.respond([])
            return
        }
        if (!interaction.isRepliable()) return
        const t = await translatorForInteraction(interaction)
        await interaction.reply({
            content: t('music.restartNotice.moving'),
            ephemeral: true,
        })
    } catch (error) {
        debugLog({
            message: 'Could not answer an interaction for a guild mid-move',
            error,
        })
    }
}

const interactionClients = new WeakSet<Client>()

/**
 * Registers the interaction handler once per client. A deploy standby
 * registers it early, to answer the guilds handed to it one by one, and the
 * full event setup at its activation must not add a second one. Each
 * process answers only the guilds it plays (guildHandoverState.ts): a
 * standby the guilds it received, the old bot all but those it handed over.
 */
export function registerInteractionHandler(client: Client): void {
    if (interactionClients.has(client)) return
    interactionClients.add(client)
    client.on(Events.InteractionCreate, (interaction: Interaction) => {
        if (!shouldHandleGuildInteraction(interaction.guildId, isStandby())) {
            // The old bot, mid-move of this guild: the standby does not
            // answer it yet, so say why instead of leaving it unanswered.
            if (!isStandby() && isGuildHandoverInFlight(interaction.guildId)) {
                void replyGuildMoving(interaction)
            }
            return
        }
        handleInteractionCreate(client, interaction).catch((error) => {
            errorLog({ message: 'Error handling interaction:', error })
        })
    })
}

export default function handleEvents(client: Client) {
    handleClientReady(client)
    registerInteractionHandler(client)
    handleMessageCreate(client)
    handleMemberEvents(client)
    handleAuditEvents(client)
    handleReactionEvents(client)
    handleError(client)
    handleWarn(client)
    handleDebug(client)
    handleGuildCreate(client)
    setupPendingPlayOnVoiceJoin(client)
    // After the pending /play: a /play waiting for the same join goes first.
    setupArmedMixOnVoiceJoin(client)
    setupServerPlaylistOffer(client)
    handleGuildDelete(client)
    handleChannelDelete(client)
    handleGuildScheduledEventCreate(client)
}
