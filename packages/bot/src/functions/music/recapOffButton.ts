import {
    ComponentType,
    MessageFlags,
    PermissionFlagsBits,
    type APIComponentInContainer,
    type APIMessageTopLevelComponent,
    type ButtonInteraction,
} from 'discord.js'
import { errorLog, infoLog } from '@lucky/shared/utils'
import { recordActivationEvent } from '@lucky/shared/services'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { disableRecap } from '../../services/recap/recapStore'

/** Custom id of the "Turn off weekly recap" button on every recap (#2738). */
export const RECAP_OFF_BUTTON_ID = 'recap_off'

/**
 * A Components V2 recap message (recapMessage.ts) without its buttons: every
 * action row goes, and a muted "turned off" line takes the off switch's
 * place. The text
 * and the cards stay, since they are the server's week. Clearing all
 * components, as the embed recap does, would empty a V2 message.
 */
export function recapComponentsWithoutButtons(
    components: Array<{ toJSON(): unknown }>,
    offDone: string,
): APIMessageTopLevelComponent[] {
    const done: APIMessageTopLevelComponent = {
        type: ComponentType.TextDisplay,
        content: `-# ${offDone}`,
    }
    let marked = false
    const strip = (
        children: APIComponentInContainer[],
    ): APIComponentInContainer[] =>
        children.flatMap((child): APIComponentInContainer[] => {
            if (child.type === ComponentType.ActionRow) return []
            if (child.type === ComponentType.Section) {
                marked = true
                return [
                    {
                        type: ComponentType.TextDisplay,
                        content: `-# ${offDone}`,
                    },
                ]
            }
            return [child]
        })
    const kept = components
        .map((c) => c.toJSON() as APIMessageTopLevelComponent)
        .flatMap((c): APIMessageTopLevelComponent[] => {
            if (c.type === ComponentType.Container) {
                return [{ ...c, components: strip(c.components) }]
            }
            if (c.type === ComponentType.ActionRow) return []
            if (c.type === ComponentType.Section) {
                marked = true
                return [done]
            }
            return [c]
        })
    // The second recap message keeps its off switch in a plain row: the
    // line saying it is off goes at the end.
    return marked ? kept : [...kept, done]
}

/**
 * Same rule as /recap off: only Manage Server may turn the recap off. The
 * card is public, so anyone else gets an ephemeral refusal and the button
 * stays. The off is guild-wide, even from a card in an older channel.
 */
export async function handleRecapOffButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const guildId = interaction.guildId
    if (!guildId) return
    // Ack first: a cold-guild locale lookup and the DB call can each outlast
    // the 3s interaction window.
    await interaction.deferUpdate()
    const t = await translatorForInteraction(interaction)
    const reply = (content: string) =>
        interaction.followUp({ content, flags: MessageFlags.Ephemeral })

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
        await reply(t('music.recap.needManageGuild'))
        return
    }

    try {
        const wasOn = await disableRecap(guildId)
        if (wasOn) {
            infoLog({
                message: 'recap: disabled from the card',
                data: { guildId },
            })
            void recordActivationEvent(guildId, 'recap_disabled', 'card')
        }
        const message = interaction.message
        await interaction.editReply({
            components: message.flags.has(MessageFlags.IsComponentsV2)
                ? recapComponentsWithoutButtons(
                      message.components,
                      t('music.recap.offDone'),
                  )
                : [],
        })
        await reply(
            t(wasOn ? 'music.recap.disabled' : 'music.recap.alreadyOff'),
        )
    } catch (error) {
        errorLog({
            message: 'recap: off button failed',
            error,
            data: { guildId },
        })
        await reply(t('music.recap.failed'))
    }
}
