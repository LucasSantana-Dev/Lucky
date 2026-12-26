import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    type Client,
    type Guild,
} from 'discord.js'
import { EmbedBuilder } from '@discordjs/builders'
import type { TFunction } from 'i18next'
import { COLOR, type BotLanguage } from '@lucky/shared/constants'
import { errorLog, telemetryLog } from '@lucky/shared/utils'
import { translatorFor } from '../../i18n/index'
import { languageForInteraction } from '../../i18n/translatorForInteraction'
import {
    OFFER_TTL_MS,
    claimCappedOffer,
    offerChannelId,
    recentlyIn,
    releaseCappedOffer,
    resolveOfferChannel,
    voiceBlocker,
    type OfferCap,
    type OfferOutcome,
} from '../serverPlaylist/offerGates'

/** The id ends in the card's language: the button plays the list it showed. */
export const CHRISTMAS_MIX_BUTTON_PREFIX = 'christmas_mix:'

/** 24 and 25 Dec 2026 in America/Sao_Paulo (UTC-3). */
const WINDOW_START = Date.parse('2026-12-24T03:00:00Z')
const WINDOW_END = Date.parse('2026-12-26T03:00:00Z')

export function isChristmasMixOpen(now: number): boolean {
    return now >= WINDOW_START && now < WINDOW_END
}

type MixSong = { title: string; author: string }

const COMMON: MixSong[] = [
    { title: 'All I Want for Christmas Is You', author: 'Mariah Carey' },
    { title: 'Last Christmas', author: 'Wham!' },
    { title: 'Jingle Bell Rock', author: 'Bobby Helms' },
    { title: "Rockin' Around the Christmas Tree", author: 'Brenda Lee' },
    { title: 'Feliz Navidad', author: 'José Feliciano' },
    { title: 'Let It Snow! Let It Snow! Let It Snow!', author: 'Dean Martin' },
    {
        title: "It's Beginning to Look a Lot Like Christmas",
        author: 'Michael Bublé',
    },
    { title: 'Happy Xmas (War Is Over)', author: 'John Lennon' },
]

/** The two local songs land at positions 1 and 6. */
function localFirst(first: MixSong, sixth: MixSong): MixSong[] {
    return [first, ...COMMON.slice(0, 4), sixth, ...COMMON.slice(4)]
}

export const CHRISTMAS_MIX_TRACKS: Record<BotLanguage, MixSong[]> = {
    'pt-BR': localFirst(
        { title: 'Então É Natal', author: 'Simone' },
        { title: 'Boas Festas', author: 'João Gilberto' },
    ),
    en: [
        ...COMMON,
        { title: 'White Christmas', author: 'Bing Crosby' },
        {
            title: 'Have Yourself a Merry Little Christmas',
            author: 'Frank Sinatra',
        },
    ],
    es: localFirst(
        { title: 'Mi Burrito Sabanero', author: 'Juanes' },
        { title: 'Los Peces en el Río', author: 'Pandora' },
    ),
}

// The TTL outlives the 48 h window, so a guild gets the card once.
const cap: OfferCap = {
    claimed: new Map(),
    prefix: 'christmas_mix_offer:2026:',
    ttlMs: 7 * 24 * 60 * 60 * 1000,
}

/** Test hook: forget every guild. */
export function resetChristmasMixState(): void {
    cap.claimed.clear()
}

/** Memory only: cheap enough for every voice join. */
export function wasChristmasMixOffered(guildId: string, now: number): boolean {
    return recentlyIn(cap.claimed, guildId, now, cap.ttlMs)
}

export function buildChristmasMixCard(language: BotLanguage, t: TFunction) {
    const list = CHRISTMAS_MIX_TRACKS[language].map(
        (song, i) =>
            `\`${String(i + 1).padStart(2, '0')}\` **${song.title}** · ${song.author}`,
    )
    const embed = new EmbedBuilder()
        .setColor(COLOR.LUCKY_PURPLE)
        .setTitle(t('music.christmasMix.title'))
        .setDescription([t('music.christmasMix.body'), '', ...list].join('\n'))
        .setFooter({ text: t('music.christmasMix.footer') })
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
            .setCustomId(`${CHRISTMAS_MIX_BUTTON_PREFIX}${language}`)
            .setLabel(t('music.christmasMix.button'))
            .setEmoji('▶️')
            .setStyle(ButtonStyle.Primary),
    )
    return { embeds: [embed], components: [row] }
}

/**
 * Posts the Christmas card in the recap channel, once per guild, under the
 * same "is the call waiting for music" checks as the server playlist offer.
 */
export async function offerChristmasMix(
    client: Client,
    guild: Guild,
    memberId: string,
    now = Date.now(),
): Promise<OfferOutcome> {
    const guildId = guild.id
    try {
        const blocker = voiceBlocker(client, guild, memberId)
        if (blocker) return blocker
        if (wasChristmasMixOffered(guildId, now)) return 'already_offered'
        const target = await offerChannelId(guildId)
        if (typeof target === 'string') return target
        const destination = resolveOfferChannel(guild, target.channelId)
        if (!destination) return 'no_channel'
        const { channel } = destination

        const language = await languageForInteraction({ guildId, guild })
        const card = buildChristmasMixCard(language, translatorFor(language))
        if (!(await claimCappedOffer(cap, guildId, now))) {
            return 'already_offered'
        }
        const message = await channel
            .send({ ...card, allowedMentions: { parse: [] } })
            .catch(async (error: unknown) => {
                await releaseCappedOffer(cap, guildId)
                throw error
            })
        const cleanup = setTimeout(() => {
            void message.edit({ components: [] }).catch(() => undefined)
        }, OFFER_TTL_MS)
        cleanup.unref?.()
        telemetryLog('christmas_mix', { guildId, kind: 'offered', language })
        return 'sent'
    } catch (error) {
        errorLog({
            message: 'christmas mix: offer failed',
            error,
            data: { guildId },
        })
        return 'failed'
    }
}
