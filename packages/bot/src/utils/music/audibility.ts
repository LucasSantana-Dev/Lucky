import type { GuildQueue } from 'discord-player'
import type { VoiceState } from 'discord.js'
import { ChannelType, PermissionFlagsBits } from 'discord.js'
import type { TFunction } from 'i18next'

/**
 * Whether the bot can be heard in the normal voice channel it is in.
 *
 * `not-applicable` covers stage channels (setupStageSpeaker owns those, where
 * the silent failure is the audience suppress flag) and states with no
 * channel or no cached bot member.
 */
export type AudibilityOutcome =
    | 'not-applicable'
    | 'audible'
    | 'server-muted'
    | 'no-speak'
    | 'no-speak-muted'

/**
 * Two ways the bot plays into a normal voice channel and nobody hears it,
 * with no error anywhere: the channel denies it **Speak**, or a moderator
 * server-muted it. In both, discord-player logs "Started playing" and the
 * queue drains into silence. A new server reported exactly this through the
 * admin feedback prompt on 2026-11-26 ("I was not able to hear the music"),
 * after restarting the same track five times in eleven minutes.
 *
 * Neither is changed from here. A server mute is a moderator's decision, so
 * the bot never lifts it even when it holds **Mute Members**; the caller
 * tells the channel what to change instead.
 */
export function ensureAudible(voice: VoiceState): AudibilityOutcome {
    const channel = voice.channel
    if (!channel || channel.type !== ChannelType.GuildVoice) {
        return 'not-applicable'
    }

    const me = voice.guild.members.me
    if (!me) return 'not-applicable'

    const muted = voice.serverMute === true
    if (!me.permissionsIn(channel).has(PermissionFlagsBits.Speak)) {
        return muted ? 'no-speak-muted' : 'no-speak'
    }
    return muted ? 'server-muted' : 'audible'
}

/** What to tell people for each outcome they can fix, as locale keys. */
export const AUDIBILITY_NOTICES: Partial<
    Record<AudibilityOutcome, { title: string; body: string }>
> = {
    'no-speak': {
        title: 'music.voiceNotice.noSpeakTitle',
        body: 'music.voiceNotice.noSpeak',
    },
    'no-speak-muted': {
        title: 'music.voiceNotice.noSpeakTitle',
        body: 'music.voiceNotice.noSpeakMuted',
    },
    'server-muted': {
        title: 'music.voiceNotice.serverMutedTitle',
        body: 'music.voiceNotice.serverMuted',
    },
}

/**
 * The line the now-playing panel carries while nobody can hear the bot. The
 * notice sent on join is one message that the panel lands under seconds later;
 * a server mute outlives the call, so the next person to play music there got
 * a panel that looked fine and no sound. Empty when the bot can be heard.
 */
export function inaudibleLine(queue: GuildQueue, t: TFunction): string {
    const voice = queue.guild.members?.me?.voice
    const notice = voice && AUDIBILITY_NOTICES[ensureAudible(voice)]
    return notice ? `\n\n🔇 ${t(notice.body)}` : ''
}
