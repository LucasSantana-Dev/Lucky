import type { ButtonInteraction } from 'discord.js'
import { coerceBotLanguage } from '@lucky/shared/constants'
import { telemetryLog } from '@lucky/shared/utils'
import {
    CHRISTMAS_MIX_BUTTON_PREFIX,
    CHRISTMAS_MIX_TRACKS,
} from '../../services/christmasMix/christmasMix'
import {
    oncePerMessage,
    playFromButton,
    startTracks,
} from './serverPlaylistButton'

/** "Play the mix" on the Christmas card: the list that card showed. */
export async function handleChristmasMixButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    const language = coerceBotLanguage(
        interaction.customId.slice(CHRISTMAS_MIX_BUTTON_PREFIX.length),
    )
    telemetryLog('christmas_mix', { guildId, kind: 'clicked', language })

    await oncePerMessage(interaction, () =>
        playFromButton(
            interaction,
            'music.christmasMix',
            async (client, voiceChannel) => {
                const result = await startTracks(
                    client,
                    interaction,
                    voiceChannel,
                    CHRISTMAS_MIX_TRACKS[language],
                    'christmas mix',
                )
                if (result.ok) {
                    telemetryLog('christmas_mix', {
                        guildId,
                        kind: 'played',
                        language,
                        queued: String(result.queued),
                    })
                }
                return result
            },
        ),
    )
}
