import type { Readable } from 'node:stream'
import { useExtractorSnapshot } from './extractorSnapshot'
import { Player, onBeforeCreateStream } from 'discord-player'
import type { BaseExtractor, GuildQueue, Track } from 'discord-player'
import {
    SoundCloudExtractor,
    AppleMusicExtractor,
    VimeoExtractor,
} from '@discord-player/extractor'
import { SpotifyExtractor } from 'discord-player-spotify'
import { GuardedAttachmentExtractor } from './guardedAttachmentExtractor'
import type { CustomClient } from '../../types'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import {
    createResilientStream,
    streamSpotifyTrackViaBridge,
} from './resilientStreamBridge'
import { rememberPrewarmConsumer } from './prewarmIdentity'
import { refreshSoundCloudClientId } from './soundcloudMatcher'
import { setExtractorDegraded } from './extractorHealth'
import { capSessionHistory } from './sessionHistoryCap'
import { respectDisabledEffects } from './disabledEffects'
import { trackExtractorRegistration } from './extractorReadiness'
import { logSpotifyApiFailures } from './spotifyApiFailureLog'
import { useSpotifyApiForIsrc } from './spotifyIsrc'
import { isHostedYoutubeEnabled } from '../../config/featureFlags'
import { fillYoutubePlaylistDetails } from './youtubePlaylistDetails'
import { SearchCache } from './searchCache'
import { guardYoutubeSearch } from './youtubeSearchGuard'
import { leaveLinksOfOtherSites } from './youtubeLinkGuard'
import { useSafeShortLinks } from './shortLinks'
import { useAppleMusicPages } from './appleMusicPages'
import {
    ATTACHMENT_EXTRACTOR_ID,
    isAttachmentTrack,
} from './attachmentExtractorId'
import {
    rememberStreamGuild,
    runInGuildLogContext,
    runInStreamLogContext,
} from './queueLogContext'

// Only the guarded extractor may stream an attachment link. Asked from the
// hook, its refusal ends the play; asked from the extractor chain, it would
// make discord-player search the title and play something else.
const streamAttachment = async (track: Track, queue: GuildQueue) => {
    const extractor = queue.player.extractors.get(ATTACHMENT_EXTRACTOR_ID)
    if (!extractor) throw new Error('Attachment extractor is not registered')
    // The guarded extractor always answers with a Readable.
    return (await extractor.stream(track)) as Readable
}

type CreatePlayerParams = {
    client: CustomClient
}

export const createPlayer = ({ client }: CreatePlayerParams): Player => {
    try {
        infoLog({ message: 'Creating player...' })

        // Global hook, read when a queue is created: Spotify and Apple Music
        // tracks go straight to the bridge, once (#2740). Must run before any
        // queue.
        // Each stream is logged under the guild that asked for it, not the
        // context that happened to start the player (queueLogContext.ts).
        onBeforeCreateStream((track, _queryType, queue) => {
            const guildId = queue?.guild?.id
            rememberStreamGuild(track, guildId)
            rememberPrewarmConsumer(track, queue)
            return runInGuildLogContext(guildId, () =>
                isAttachmentTrack(track)
                    ? streamAttachment(track, queue)
                    : streamSpotifyTrackViaBridge(track),
            )
        })

        useSafeShortLinks()

        const player: Player = new Player(client, {
            queryCache: new SearchCache(() => player),
        })
        useExtractorSnapshot(player.extractors)
        registerExtractors(player)

        player.setMaxListeners(20)
        player.events.on('queueCreate', capSessionHistory)
        player.events.on('willPlayTrack', respectDisabledEffects)

        infoLog({ message: 'Player created successfully' })
        return player
    } catch (error) {
        errorLog({ message: 'Error creating player:', error })
        throw error
    }
}

const registerExtractors = (player: Player): void => {
    // Register all extractors asynchronously in initialization order:
    //   Spotify → play-dl SoundCloud init (yt-dlp bridge) → YouTube → SoundCloud extractor → Apple Music → Vimeo → Attachments
    // Fire without awaiting so createPlayer() returns synchronously.
    const registration = registerExtractorsInOrder(player).catch((error) => {
        errorLog({
            message: 'Extractor init failed — music features degraded',
            error,
        })
    })
    trackExtractorRegistration(player, registration)
}

export const registerExtractorsInOrder = async (
    player: Player,
): Promise<void> => {
    // 1. Spotify — first priority for searches and Spotify URLs
    await registerSpotifyExtractor(player)

    // 2. YouTube — register BEFORE the play-dl SoundCloud init. play-dl is
    //    unmaintained and getFreeClientID() is a network call; sequencing it
    //    ahead of YouTube meant a slow/hanging play-dl call delayed YouTube
    //    registration, leaving #play of YouTube URLs returning "No results
    //    found" until the call resolved (#1468). Extractor priority is
    //    unchanged (Spotify → YouTube → SoundCloud …).
    //
    //    Gated by HOSTED_YOUTUBE_ENABLED (decisions/2026-09-27-music-first-
    //    positioning.md point 3): skipping registration here means nothing
    //    downstream can search or stream via YouTube: there is no extractor
    //    left to serve a `youtubeSearch`/`youtubeVideo` query.
    if (isHostedYoutubeEnabled()) {
        await loadYoutubeExtractor(player)
    } else {
        infoLog({
            message:
                'HOSTED_YOUTUBE_ENABLED=false, skipping YouTube extractor registration',
        })
    }

    // 3. play-dl SoundCloud client id — used only at stream time by the bridge;
    //    bounded so a hang cannot stall the remaining registrations.
    await initPlayDlSoundCloud()

    // 4. SoundCloud, Apple Music, Vimeo, Attachments
    await registerRemainingExtractors(player)
}

export const registerSpotifyExtractor = async (
    player: Player,
): Promise<void> => {
    // Failures here were previously warn-only, with no health state: unlike
    // YouTube, Spotify never touched setExtractorDegraded, so a bot running
    // without a Spotify extractor looked identical to one where the artist
    // genuinely had no tracks. warnLog also never reaches Sentry — only
    // errorLog does (utils/general/log/service.ts) — so nothing surfaced
    // anywhere (#2051).
    try {
        const registered = await player.extractors.register(SpotifyExtractor, {
            clientId: process.env.SPOTIFY_CLIENT_ID ?? undefined,
            clientSecret: process.env.SPOTIFY_CLIENT_SECRET ?? undefined,
            // No market by default: 'US' ranked Brazilian requests below
            // unrelated US tracks (#3055). Audio comes through the YouTube
            // bridge, so the market only changes the search order.
            market: process.env.SPOTIFY_MARKET || undefined,
        })
        if (!registered) {
            setExtractorDegraded('spotify', true)
            errorLog({
                message:
                    'SpotifyExtractor registration returned null — Spotify searches degraded until restart',
            })
            return
        }
        setExtractorDegraded('spotify', false)
        logSpotifyApiFailures(registered)
        // After the wrap above, so ISRC lookups share its 429 block.
        useSpotifyApiForIsrc(registered)
        infoLog({
            message: 'Registered SpotifyExtractor (priority 1)',
            // Without both credentials the extractor scrapes an anonymous
            // web-player token instead of using the Web API app.
            data: {
                credentials: Boolean(
                    process.env.SPOTIFY_CLIENT_ID &&
                    process.env.SPOTIFY_CLIENT_SECRET,
                ),
            },
        })
    } catch (error) {
        setExtractorDegraded('spotify', true)
        errorLog({
            message:
                'SpotifyExtractor failed to register — Spotify searches degraded until restart',
            error,
        })
    }
}

export const registerRemainingExtractors = async (
    player: Player,
): Promise<void> => {
    useAppleMusicPages()

    const extractors = [
        { extractor: SoundCloudExtractor, name: 'SoundCloud' },
        { extractor: AppleMusicExtractor, name: 'Apple Music' },
        { extractor: VimeoExtractor, name: 'Vimeo' },
        { extractor: GuardedAttachmentExtractor, name: 'Attachments' },
    ]

    for (const { extractor, name } of extractors) {
        try {
            const registered = await player.extractors.register(extractor, {})
            if (!registered) {
                warnLog({
                    message: `${name} extractor registration returned null`,
                })
            }
        } catch (error) {
            warnLog({ message: `${name} extractor failed to register`, error })
        }
    }

    infoLog({
        message: 'Registered: SoundCloud, Apple Music, Vimeo, Attachments',
    })
}

const initPlayDlSoundCloud = async (): Promise<void> => {
    try {
        // Shared with the bridge's per-failure refresh (#2139) so the boot path
        // and the recovery path cannot drift apart.
        await refreshSoundCloudClientId()
    } catch (error) {
        warnLog({
            message:
                'play-dl: SoundCloud client ID init failed — bridge may not stream',
            error,
        })
    }
}

type YoutubeExtractorModule = {
    YoutubeExtractor?: typeof BaseExtractor<object>
    YoutubeiExtractor?: typeof BaseExtractor<object>
}

const YOUTUBE_REGISTER_ATTEMPTS = 2

const loadYoutubeExtractor = async (player: Player): Promise<void> => {
    // Retry: a transient import/activation failure here used to be swallowed,
    // leaving the bot with NO YouTube extractor until the next restart — every
    // #play of a YouTube URL then returns "No results found" (#1468).
    for (let attempt = 1; attempt <= YOUTUBE_REGISTER_ATTEMPTS; attempt++) {
        try {
            const mod =
                (await import('discord-player-youtubei')) as YoutubeExtractorModule

            // v3 renamed YoutubeiExtractor → YoutubeExtractor
            const YoutubeExtractor =
                mod.YoutubeExtractor ?? mod.YoutubeiExtractor
            if (!YoutubeExtractor) {
                setExtractorDegraded('youtube', true)
                warnLog({
                    message:
                        'discord-player-youtubei: no extractor export found — skipping YouTube extractor',
                })
                return
            }

            // register() swallows activate() errors (emits 'error', returns
            // null), so capture the cause to log it instead of a bare null.
            let activateError: unknown
            const onActivateError = (
                _ctx: unknown,
                _extractor: unknown,
                error: unknown,
            ): void => {
                activateError = error
            }
            player.extractors.on('error', onActivateError)
            let registered
            try {
                registered = await player.extractors.register(
                    YoutubeExtractor,
                    {
                        createStream: (
                            track: Parameters<typeof createResilientStream>[0],
                            ext?: unknown,
                        ) =>
                            runInStreamLogContext(track, ext, () =>
                                createResilientStream(track, ext),
                            ),
                    },
                )
            } finally {
                player.extractors.off('error', onActivateError)
            }

            if (registered) {
                fillYoutubePlaylistDetails(registered)
                guardYoutubeSearch(registered)
                leaveLinksOfOtherSites(registered)
                setExtractorDegraded('youtube', false)
                infoLog({
                    message:
                        'Registered YoutubeExtractor (SoundCloud bridge + YouTube fallback)',
                })
                return
            }

            warnLog({
                message: `YoutubeExtractor registration returned null (attempt ${attempt}/${YOUTUBE_REGISTER_ATTEMPTS})`,
                error: activateError,
            })
        } catch (error) {
            warnLog({
                message: `YouTube extractor registration failed (attempt ${attempt}/${YOUTUBE_REGISTER_ATTEMPTS})`,
                error,
            })
        }

        if (attempt < YOUTUBE_REGISTER_ATTEMPTS) {
            await new Promise((resolve) => setTimeout(resolve, 1_000))
        }
    }

    // Escalate to errorLog (not warn): the bot is now running degraded and
    // YouTube playback will fail until restart — this must be visible.
    setExtractorDegraded('youtube', true)
    errorLog({
        message:
            'YouTube extractor unavailable after retries — #play of YouTube URLs will fail until restart. Falling back to SoundCloud/Spotify only.',
    })
}

export { streamViaYtDlp, streamViaYtDlpSearch } from './ytdlpProcess'
export { createResilientStream } from './resilientStreamBridge'
export {
    streamViaSoundCloud,
    findMatchingSoundCloudResult,
    parseDurationString,
} from './soundcloudMatcher'
