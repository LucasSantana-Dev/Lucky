import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
    MessageFlags,
    type ChatInputCommandInteraction,
} from 'discord.js'
import { recordActivationEvent } from '@lucky/shared/services'
import { errorLog, getPrismaClient, infoLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { getFrontendOrigin } from '../../utils/general/frontendOrigin'
import { resolveGuildQueue } from '../musicManagement/queueResolver'
import type { CustomClient } from '../../types'

/** A guild that played this much likes Lucky enough to want it tuned. */
export const TASTE_TIP_MIN_PLAYS = 50

/** Commands whose successful use means "this person is driving the music". */
const TRIGGER_COMMANDS: ReadonlySet<string> = new Set([
    'play',
    'playtop',
    'playskip',
    'search',
])

// Guilds checked recently, so a busy guild costs one lookup per hour and not
// one per command. The database stays the record of who got the tip.
const RECHECK_MS = 60 * 60 * 1000
const MAX_CHECKED = 2000
const checkedAt = new Map<string, number>()

/** Puts the dashboard line after the command lines, before the closing note. */
export function tasteTipDescription(
    base: string,
    panelLine: string | null,
): string {
    if (!panelLine) return base
    const cut = base.lastIndexOf('\n\n')
    if (cut === -1) return `${base}\n${panelLine}`
    return `${base.slice(0, cut)}\n${panelLine}${base.slice(cut)}`
}

/** Test helper: forget the in-memory recheck window. */
export function resetTasteTipState(): void {
    checkedAt.clear()
}

function recentlyChecked(guildId: string, now: number): boolean {
    const at = checkedAt.get(guildId)
    if (at !== undefined && now - at < RECHECK_MS) return true
    checkedAt.delete(guildId)
    checkedAt.set(guildId, now)
    if (checkedAt.size > MAX_CHECKED) {
        const oldest = checkedAt.keys().next()
        if (!oldest.done) checkedAt.delete(oldest.value)
    }
    return false
}

/**
 * Once a guild passes TASTE_TIP_MIN_PLAYS, tells the person who just queued
 * music how to steer autoplay (👍/👎 on the player, `/taste`). New guilds
 * that stay run hours of autoplay and reject about 1 pick in 5 (Game Room,
 * 2026-12-03) without knowing they can teach it.
 *
 * Ephemeral, once per guild ever, never a DM
 * (decisions/2026-06-18-in-bot-growth.md). Best effort: any failure is
 * logged and swallowed so it can never break the command that triggered it.
 */
export async function maybeSendTasteTip(
    interaction: ChatInputCommandInteraction,
    now: Date = new Date(),
): Promise<boolean> {
    try {
        const guildId = interaction.guildId
        if (!guildId || !TRIGGER_COMMANDS.has(interaction.commandName)) {
            return false
        }
        // followUp needs an acknowledged interaction.
        if (!interaction.replied && !interaction.deferred) return false
        const { queue } = resolveGuildQueue(
            interaction.client as CustomClient,
            guildId,
        )
        if (!queue?.currentTrack || queue.node.isPaused()) return false
        if (recentlyChecked(guildId, now.getTime())) return false

        const prisma = getPrismaClient()
        const sent = await prisma.activationEvent.findFirst({
            where: { guildDiscordId: guildId, kind: 'taste_tip' },
            select: { id: true },
        })
        if (sent) return false

        const plays = await prisma.trackHistory.count({ where: { guildId } })
        if (plays < TASTE_TIP_MIN_PLAYS) return false

        // Recorded first: a failed write sends nothing, and a failed send is
        // not repeated.
        const recorded = await recordActivationEvent(
            guildId,
            'taste_tip',
            interaction.commandName,
        )
        if (!recorded) return false

        const t = await translatorForInteraction(interaction)
        const origin = getFrontendOrigin()
        await interaction.followUp({
            embeds: [
                new EmbedBuilder()
                    .setColor(0x8b5cf6)
                    .setTitle(t('music.tasteTip.title'))
                    .setDescription(
                        tasteTipDescription(
                            t('music.tasteTip.description'),
                            origin ? t('music.tasteTip.panelLine') : null,
                        ),
                    ),
            ],
            components: origin
                ? [
                      new ActionRowBuilder<ButtonBuilder>().addComponents(
                          new ButtonBuilder()
                              .setLabel(t('music.tasteTip.panelButton'))
                              .setURL(`${origin}/music/artists`)
                              .setStyle(ButtonStyle.Link),
                      ),
                  ]
                : [],
            flags: MessageFlags.Ephemeral,
        })
        infoLog({
            message: 'taste tip: sent',
            data: { guildId, command: interaction.commandName, plays },
        })
        return true
    } catch (error) {
        errorLog({
            message: 'taste tip: failed',
            error,
            data: { guildId: interaction.guildId },
        })
        return false
    }
}
