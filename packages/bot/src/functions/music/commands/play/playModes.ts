import { markCommandOutcome } from '../../../../utils/monitoring/commandOutcome'
import { classifyPlayFailure } from './handlers/playErrorMessage'
import {
    beginRequest,
    bindTracks,
} from '../../../../services/musicManagement/playRequestEvidence'
import {
    escapeMarkdown,
    type ChatInputCommandInteraction,
    type Guild,
    type GuildMember,
} from 'discord.js'
import type { GuildQueue, Track } from 'discord-player'
import type { TFunction } from 'i18next'
import { normalizeArtistKey } from '@lucky/shared/utils/artistKey'
import { searchDeezerArtists } from '@lucky/shared/utils/deezer/deezerCatalog'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import {
    autoplayWantsTracks,
    turnAutoplayOff,
    turnAutoplayOn,
} from '../../../../handlers/player/autoplayToggle'
import type { TrackChoice } from '../../../../handlers/trackSuggestions'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'
import { resolveGuildQueue } from '../../../../services/musicManagement/queueResolver'
import { setReplenishSuppressed } from '../../../../services/musicManagement/replenishSuppressionStore'
import {
    focusBasis,
    pickFocusTracks,
    queueFocusTracks,
} from '../../../../services/musicRecommendation/autoplay/focusRefill'
import { markAndRecordAutoplayTrack } from '../../../../services/musicRecommendation/autoplay/queueMarkers'
import { replenishQueue } from '../../../../services/musicRecommendation/autoplay/replenisher'
import {
    clearSessionFocus,
    setSessionFocus,
    type SessionFocus,
} from '../../../../services/musicRecommendation/autoplay/sessionFocus'
import type { CustomClient } from '../../../../types'
import { getAllHistoryTracks } from '../../../../utils/music/historyTracks'
import { playMix } from '../../recapMixButton'
import { reserveCollaborativeRequest } from './handlers/collaborativeLimit'
import { runPostPlayBackgroundOps } from './handlers/postPlayBackgroundOps'
import { moveTrackToTop } from './queryUtils'

// `/play dj`, `/play artist X` and `/play genre X` are read from the query
// text, not subcommands: Discord makes a command with subcommands unusable on
// its own, so they would take plain `/play <song>` away.
const DJ_VALUE = 'lucky:dj'
const NAMED_MODE =
    /^(?:lucky:)?(?:(artist|artista)|genre|genero|género|gênero)(?::\s*|\s+)(\S.*)$/i
/** Discord caps a choice name and value at 100 characters. */
const NAME_LIMIT = 60
const CHOICE_LIMIT = 100
const MAX_CHOICES = 10
const ARTIST_LOOKUP_TIMEOUT_MS = 1_500

/** Suggested genres. Any other Last.fm tag works when typed in full. */
const GENRES = [
    'pop',
    'rock',
    'hip-hop',
    'rap',
    'trap',
    'funk carioca',
    'sertanejo',
    'pagode',
    'samba',
    'mpb',
    'forro',
    'lofi',
    'electronic',
    'house',
    'techno',
    'indie',
    'alternative rock',
    'classic rock',
    'metal',
    'punk',
    'emo',
    'r&b',
    'soul',
    'funk',
    'jazz',
    'blues',
    'reggae',
    'reggaeton',
    'latin',
    'country',
    'gospel',
    'classical',
    'k-pop',
    'j-pop',
    'anime',
    'phonk',
] as const

function fold(text: string): string {
    return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

/** What the query asks the session to stick to, or null for a normal search. */
export function parsePlayMode(query: string | null): SessionFocus | null {
    const text = (query ?? '').normalize('NFC').trim()
    if (text === DJ_VALUE || text.toLowerCase() === 'dj') return { kind: 'dj' }
    // "Artist Vs Poet - Runaway" is a song: suggestions send "Artist - Title".
    if (!text.startsWith('lucky:') && text.includes(' - ')) return null
    const match = NAMED_MODE.exec(text)
    if (!match) return null
    const name = match[2].trim().slice(0, NAME_LIMIT)
    return match[1]
        ? { kind: 'artist', name }
        : { kind: 'genre', name: name.toLowerCase() }
}

function choice(
    t: TFunction,
    kind: 'artist' | 'genre',
    name: string,
): TrackChoice {
    const short = name.slice(0, NAME_LIMIT)
    return {
        name: t(`music.playMode.choice.${kind}`, { name: short }).slice(
            0,
            CHOICE_LIMIT,
        ),
        value: `lucky:${kind}:${short}`,
    }
}

async function artistChoices(
    name: string,
    t: TFunction,
): Promise<TrackChoice[]> {
    const found = await searchDeezerArtists(
        name,
        MAX_CHOICES,
        AbortSignal.timeout(ARTIST_LOOKUP_TIMEOUT_MS),
    ).catch(() => [])
    const names = new Map(
        found.map((a) => [normalizeArtistKey(a.name), a.name] as const),
    )
    return [...names.values()].map((n) => choice(t, 'artist', n))
}

function genreChoices(typed: string, t: TFunction): TrackChoice[] {
    const wanted = fold(typed)
    const known = GENRES.filter((genre) => genre.includes(wanted))
    const names =
        !wanted || known.some((g) => g === wanted) ? known : [wanted, ...known]
    return names.slice(0, MAX_CHOICES).map((g) => choice(t, 'genre', g))
}

/**
 * Suggestions for someone who is asking for a mode: "dj", "artist quee",
 * "genre ro". Null when the text is a normal search.
 */
export async function playModeChoices(
    typed: string,
    t: TFunction,
): Promise<TrackChoice[] | null> {
    const text = fold(typed)
    if (/^(?:genre|genero):?$/.test(text)) return genreChoices('', t)
    const focus = parsePlayMode(typed)
    if (focus?.kind === 'artist') return artistChoices(focus.name, t)
    if (focus?.kind === 'genre') return genreChoices(focus.name, t)
    return null
}

/** The DJ suggestion: first while nothing is typed, or while "dj" is. */
export function djChoice(typed: string, t: TFunction): TrackChoice[] {
    if (!'dj'.startsWith(fold(typed))) return []
    return [
        {
            name: t('music.playMode.choice.dj').slice(0, CHOICE_LIMIT),
            value: DJ_VALUE,
        },
    ]
}

/**
 * "Only Queen" and "Only rock" next to the songs found, when what was typed
 * is exactly an artist among them or a known genre. After the first song, so
 * pressing Enter on it still plays that song.
 */
export function withModeChoices(
    typed: string,
    tracks: TrackChoice[],
    t: TFunction,
): TrackChoice[] {
    const wanted = normalizeArtistKey(typed)
    if (!wanted) return tracks
    const artist = tracks
        .map((track) => track.value.split(' - ')[0])
        .find((name) => normalizeArtistKey(name) === wanted)
    const genre = GENRES.find((g) => g === fold(typed))
    return [
        ...tracks.slice(0, 1),
        ...(artist ? [choice(t, 'artist', artist)] : []),
        ...(genre ? [choice(t, 'genre', genre)] : []),
        ...tracks.slice(1),
    ]
}

/** Starts the focus in a session that already exists, or in a new one. */
async function startFocus(
    client: CustomClient,
    interaction: ChatInputCommandInteraction,
    focus: SessionFocus,
    first: Track,
): Promise<{ playing: boolean }> {
    const guildId = interaction.guildId as string
    const userId = interaction.user.id
    const existing = resolveGuildQueue(client, guildId).queue
    // A recent /stop or /clear keeps autoplay quiet for a while: this is a
    // new request for it.
    setReplenishSuppressed(guildId, 0)
    if (existing) applyFocus(existing, focus)

    if (existing?.currentTrack) {
        await queueFocusTracks(existing, focus, [first], userId)
        const skipNow = interaction.options.getBoolean('now') === true
        if (skipNow) moveTrackToTop(existing, first, true)
        else refill(existing, guildId)
        return { playing: skipNow }
    }

    // Nobody named the DJ's first song, so it is a pick: it must not count as
    // a request and feed the taste it came from.
    if (focus.kind === 'dj') {
        await markAndRecordAutoplayTrack(
            first,
            focusBasis(focus),
            guildId,
            userId,
        )
    }
    const member = interaction.member as GuildMember
    const voiceChannel = member.voice.channel
    if (!voiceChannel) throw new Error('member left voice before the start')
    try {
        await playMix(client, interaction, voiceChannel, [first])
    } catch (error) {
        if (existing) clearSessionFocus(existing)
        throw error
    }

    const { queue } = resolveGuildQueue(client, guildId)
    if (!queue) return { playing: true }
    if (queue !== existing) applyFocus(queue, focus)
    refill(queue, guildId)
    void runPostPlayBackgroundOps({
        queue,
        guildId,
        track: first,
        // The focus turned autoplay on: the stored choice must not undo it.
        hadQueueBeforePlay: true,
        isPlaylist: true,
        recapTarget: {
            guild: interaction.guild as Guild,
            channelId: interaction.channelId,
        },
    }).catch((error: unknown) =>
        warnLog({ message: 'Play mode: background ops failed', error }),
    )
    return { playing: true }
}

/** Drops the picks queued so far and points autoplay at the focus. */
function applyFocus(queue: GuildQueue, focus: SessionFocus): void {
    turnAutoplayOff(queue)
    setSessionFocus(queue, focus)
    turnAutoplayOn(queue)
}

function refill(queue: GuildQueue, guildId: string): void {
    void replenishQueue(queue, undefined, undefined, {
        shouldEnqueue: () => autoplayWantsTracks(queue),
    }).catch((error: unknown) =>
        errorLog({
            message: 'Play mode: first refill failed',
            error,
            data: { guildId },
        }),
    )
}

/** Runs `/play dj`, `/play artist X` or `/play genre X`. */
export async function playMode(
    client: CustomClient,
    interaction: ChatInputCommandInteraction,
    focus: SessionFocus,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const guildId = interaction.guildId as string
    const voiceChannel = (interaction.member as GuildMember | null)?.voice
        ?.channel
    const refuse = (content: string) =>
        interaction.reply({ content, ephemeral: true })
    if (!voiceChannel) {
        await refuse(t('music.serverPlaylist.noVoice'))
        return
    }
    const botChannel = interaction.guild?.members.me?.voice?.channelId
    if (botChannel && botChannel !== voiceChannel.id) {
        await refuse(t('music.serverPlaylist.busy'))
        return
    }

    if (focus.kind !== 'dj') beginRequest(interaction, guildId, 'play_mode')
    await interaction.deferReply()
    const reservation = await reserveCollaborativeRequest(interaction, guildId)
    if (!reservation) return
    const answer = (content: string) =>
        interaction.editReply({ content, allowedMentions: { parse: [] } })
    const name = focus.kind === 'dj' ? '' : escapeMarkdown(focus.name)
    try {
        const memberIds = [...voiceChannel.members.values()]
            .filter((m) => !m.user.bot)
            .map((m) => m.id)
        const { queue } = resolveGuildQueue(client, guildId)
        const [first] = await pickFocusTracks({
            player: client.player,
            guildId,
            focus,
            memberIds,
            session: queue
                ? [
                      ...(queue.currentTrack ? [queue.currentTrack] : []),
                      ...getAllHistoryTracks(queue),
                  ]
                : [],
            queued: queue?.tracks.toArray() ?? [],
            requestedBy: interaction.user,
            limit: 1,
        })
        if (!first) {
            await answer(t(`music.playMode.notFound.${focus.kind}`, { name }))
            return
        }
        bindTracks(interaction, [first])
        const { playing } = await startFocus(client, interaction, focus, first)
        reservation.commit()
        infoLog({
            message: 'Play mode started',
            data: { event: 'play_mode', guildId, focus, playing },
        })
        // Titles are escaped by the player already.
        const song = `${first.title} · ${first.author}`
        await answer(
            [
                t(`music.playMode.started.${focus.kind}`, { name }),
                t(playing ? 'music.playMode.first' : 'music.playMode.next', {
                    song,
                }),
                t('music.playMode.hint'),
            ].join('\n'),
        )
    } catch (error) {
        markCommandOutcome(interaction, classifyPlayFailure(error))
        errorLog({
            message: 'Play mode failed',
            error,
            data: { guildId, focus },
        })
        await answer(t('music.playMode.failed'))
    } finally {
        reservation.settle()
    }
}
