import { Events, type Client, type Message } from 'discord.js'
import { featureToggleService } from '@lucky/shared/services'
import { errorLog } from '@lucky/shared/utils'
import { MessagePipeline } from './message/pipeline'
import { spamHandler } from '../functions/automod/handlers/spamHandler'
import { afkHandler } from './message/afkHandler'
import { xpHandler } from './message/xpHandler'
import type { MessageContext } from './message/types'
import { notePanelChannelMessage } from './player/nowPlayingDisplay'
import { resolveGuildQueue } from '../services/musicManagement/queueResolver'
import type { CustomClient } from '../types'
import { handleDormantDmReply } from '../services/dormantDm/dormantDm'

const pipeline = new MessagePipeline()
    .register(spamHandler)
    .register(afkHandler)
    .register(xpHandler)

export function handleMessageCreate(client: Client): void {
    client.on(Events.MessageCreate, async (message: Message) => {
        try {
            // Any message counts, bots and webhooks included: they all push
            // the music panel up the channel.
            notePanelChannelMessage(
                message,
                (guildId) =>
                    resolveGuildQueue(
                        client as unknown as Pick<CustomClient, 'player'>,
                        guildId,
                    ).queue,
            )
            if (!message.guild) {
                // DMs: only a reply to the one-time quiet-guild DM is read.
                await handleDormantDmReply(message)
                return
            }
            if (!message.member) return

            const automod = await featureToggleService
                .isEnabled('AUTOMOD', { guildId: message.guild.id })
                .catch(() => false)
            const featureToggles = { AUTOMOD: automod }

            const context: MessageContext = {
                guild: message.guild,
                member: message.member,
                featureToggles,
            }

            await pipeline.execute(message, context)
        } catch (error) {
            errorLog({
                message: 'Error handling message:',
                error,
            })
        }
    })
}
