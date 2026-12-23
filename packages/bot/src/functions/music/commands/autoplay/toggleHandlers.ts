import type { ChatInputCommandInteraction, ColorResolvable } from 'discord.js'
import type { GuildQueue } from 'discord-player'
import { guildSettingsService } from '@lucky/shared/services'
import { interactionReply } from '../../../../utils/general/interactionReply'
import {
    createEmbed,
    createErrorEmbed,
    EMBED_COLORS,
    EMOJIS,
} from '../../../../utils/general/embeds'
import {
    turnAutoplayOff,
    turnAutoplayOn,
} from '../../../../handlers/player/autoplayToggle'
import { scheduleNowPlayingRefresh } from '../../../../handlers/player/nowPlayingDisplay'
import { translatorForInteraction } from '../../../../i18n/translatorForInteraction'

/**
 * `/autoplay on` and `/autoplay off`: changes the current session, if there is
 * one, and saves the choice, so the next session starts the same way.
 */
export async function handleAutoplayToggle(
    interaction: ChatInputCommandInteraction,
    queue: GuildQueue | null,
    guildId: string,
    enabled: boolean,
): Promise<void> {
    const t = await translatorForInteraction(interaction)

    // The session first: the person hears it even if saving fails.
    let removed = 0
    if (queue) {
        if (enabled) turnAutoplayOn(queue)
        else removed = turnAutoplayOff(queue)
        scheduleNowPlayingRefresh(queue)
    }

    const saved = await guildSettingsService.updateGuildSettings(guildId, {
        autoPlayEnabled: enabled,
    })
    if (!saved) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t(
                            queue
                                ? 'music.commands.autoplay.toggleSessionOnly'
                                : 'music.commands.autoplay.toggleFailed',
                        ),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const lines = [
        t(`music.commands.autoplay.${enabled ? 'turnedOn' : 'turnedOff'}`),
    ]
    if (removed > 0) {
        lines.push(
            t('music.commands.autoplay.picksRemoved', { count: removed }),
        )
    }
    await interactionReply({
        interaction,
        content: {
            embeds: [
                createEmbed({
                    title: t(
                        `music.commands.autoplay.${enabled ? 'turnedOnTitle' : 'turnedOffTitle'}`,
                    ),
                    description: lines.join('\n'),
                    color: EMBED_COLORS.AUTOPLAY as ColorResolvable,
                    emoji: EMOJIS.AUTOPLAY,
                    timestamp: true,
                }),
            ],
            ephemeral: true,
        },
    })
}
