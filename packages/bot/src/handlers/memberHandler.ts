import {
    Events,
    type Client,
    type GuildMember,
    type PartialGuildMember,
    ChannelType,
    EmbedBuilder,
} from 'discord.js'
import {
    autoMessageService,
    autoroleService,
    featureToggleService,
    roleManagementService,
    type EmbedData,
} from '@lucky/shared/services'
import { isManagementSuiteEnabled } from '../config/managementSuite'
import { dangerousRolePermissions } from '../utils/moderation/dangerousRolePermissions'
import { errorLog, debugLog } from '@lucky/shared/utils'

async function handleMemberAdd(member: GuildMember): Promise<void> {
    if (!member.guild) return

    try {
        // Assign auto-roles
        const autoroles = await autoroleService.list(member.guild.id)
        for (const autorole of autoroles) {
            const role = member.guild.roles.cache.get(autorole.roleId)
            if (!role) continue

            // Re-checked on every join: the role's permissions may have been
            // edited after it was registered as an autorole.
            const dangerous = dangerousRolePermissions(role)
            if (dangerous.length > 0) {
                errorLog({
                    message: `Skipped auto-role ${role.name} in guild ${member.guild.id}: it grants ${dangerous.join(', ')}`,
                })
                continue
            }

            if (autorole.delayMinutes > 0) {
                setTimeout(
                    () => {
                        // Terminal .catch (not `void`) so a rejection — including one
                        // thrown from the error path itself — can never escape as an
                        // unhandled promise rejection from this fire-and-forget timer.
                        ;(async () => {
                            await member.roles.add(role)
                            debugLog({
                                message: `Auto-assigned role ${role.name} to ${member.user.tag} after ${autorole.delayMinutes}m delay`,
                            })
                        })().catch((error) => {
                            errorLog({
                                message: `Failed to assign auto-role ${role.name} to ${member.user.tag}:`,
                                error,
                            })
                        })
                    },
                    autorole.delayMinutes * 60 * 1000,
                )
            } else {
                try {
                    await member.roles.add(role)
                    debugLog({
                        message: `Auto-assigned role ${role.name} to ${member.user.tag}`,
                    })
                } catch (error) {
                    errorLog({
                        message: `Failed to assign auto-role ${role.name} to ${member.user.tag}:`,
                        error,
                    })
                }
            }
        }
    } catch (error) {
        errorLog({
            message: 'Error assigning auto-roles:',
            error,
        })
    }

    const isEnabled = await featureToggleService.isEnabled('WELCOME_MESSAGES', {
        guildId: member.guild.id,
    })
    if (!isEnabled) return

    try {
        // Get welcome message for this guild
        const welcomeMessage = await autoMessageService.getWelcomeMessage(
            member.guild.id,
        )
        if (!welcomeMessage || !welcomeMessage.enabled) return

        // Find welcome channel - prioritize specified channel, then default channel
        let targetChannel = null

        if (welcomeMessage.channelId) {
            targetChannel = member.guild.channels.cache.get(
                welcomeMessage.channelId,
            )
        }

        // Fallback to system channel or first text channel
        if (!targetChannel) {
            targetChannel = member.guild.systemChannel
        }

        if (!targetChannel) {
            targetChannel = member.guild.channels.cache.find(
                (ch) => ch.type === ChannelType.GuildText,
            )
        }

        if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
            debugLog({
                message: `No suitable channel found for welcome message in ${member.guild.id}`,
            })
            return
        }

        // Prepare message content
        const content = (welcomeMessage.message ?? '')
            .replace(/{user}/g, member.user.username)
            .replace(/{mention}/g, member.toString())
            .replace(/{guild}/g, member.guild.name)
            .replace(/{count}/g, member.guild.memberCount.toString())

        // Send message
        if (welcomeMessage.embedData) {
            try {
                const embedData = (
                    typeof welcomeMessage.embedData === 'string'
                        ? JSON.parse(welcomeMessage.embedData)
                        : welcomeMessage.embedData
                ) as EmbedData
                const embed = new EmbedBuilder()
                    .setTitle(embedData.title || null)
                    .setDescription(content)

                if (embedData.color) {
                    embed.setColor(
                        parseInt(embedData.color.replace('#', ''), 16),
                    )
                }

                await targetChannel.send({ embeds: [embed] })
            } catch (_err) {
                // Fallback to text message if embed parsing fails
                await targetChannel.send(content)
            }
        } else {
            await targetChannel.send(content)
        }

        debugLog({
            message: `Sent welcome message to ${member.user.tag} in ${member.guild.name}`,
        })
    } catch (error) {
        errorLog({
            message: 'Error handling member add:',
            error,
        })
    }
}

async function handleMemberRemove(
    member: GuildMember | PartialGuildMember,
): Promise<void> {
    if (!member.guild) return

    const isEnabled = await featureToggleService.isEnabled('WELCOME_MESSAGES', {
        guildId: member.guild.id,
    })
    if (!isEnabled) return

    try {
        // Get leave message for this guild
        const leaveMessage = await autoMessageService.getLeaveMessage(
            member.guild.id,
        )
        if (!leaveMessage || !leaveMessage.enabled) return

        // Find target channel - use specified channel or system channel
        let targetChannel = null

        if (leaveMessage.channelId) {
            targetChannel = member.guild.channels.cache.get(
                leaveMessage.channelId,
            )
        }

        if (!targetChannel) {
            targetChannel = member.guild.systemChannel
        }

        if (!targetChannel) {
            targetChannel = member.guild.channels.cache.find(
                (ch) => ch.type === ChannelType.GuildText,
            )
        }

        if (!targetChannel || targetChannel.type !== ChannelType.GuildText) {
            debugLog({
                message: `No suitable channel found for leave message in ${member.guild.id}`,
            })
            return
        }

        // Prepare message content
        const content = (leaveMessage.message ?? '')
            .replace(/{user}/g, member.user.username)
            .replace(/{mention}/g, member.toString())
            .replace(/{guild}/g, member.guild.name)
            .replace(/{count}/g, member.guild.memberCount.toString())

        // Send message
        if (leaveMessage.embedData) {
            try {
                const embedData = (
                    typeof leaveMessage.embedData === 'string'
                        ? JSON.parse(leaveMessage.embedData)
                        : leaveMessage.embedData
                ) as EmbedData
                const embed = new EmbedBuilder()
                    .setTitle(embedData.title || null)
                    .setDescription(content)

                if (embedData.color) {
                    embed.setColor(
                        parseInt(embedData.color.replace('#', ''), 16),
                    )
                }

                await targetChannel.send({ embeds: [embed] })
            } catch (_err) {
                // Fallback to text message if embed parsing fails
                await targetChannel.send(content)
            }
        } else {
            await targetChannel.send(content)
        }

        debugLog({
            message: `Sent leave message for ${member.user.tag} in ${member.guild.name}`,
        })
    } catch (error) {
        errorLog({
            message: 'Error handling member remove:',
            error,
        })
    }
}

export function handleMemberEvents(client: Client): void {
    client.on(Events.GuildMemberAdd, async (member: GuildMember) => {
        if (!isManagementSuiteEnabled()) return
        try {
            await handleMemberAdd(member)
        } catch (error) {
            errorLog({
                message: 'Error in member add handler:',
                error,
            })
        }
    })

    client.on(
        Events.GuildMemberRemove,
        async (member: GuildMember | PartialGuildMember) => {
            if (!isManagementSuiteEnabled()) return
            try {
                await handleMemberRemove(member)
            } catch (error) {
                errorLog({
                    message: 'Error in member remove handler:',
                    error,
                })
            }
        },
    )

    client.on(
        Events.GuildMemberUpdate,
        async (
            oldMember: GuildMember | PartialGuildMember,
            newMember: GuildMember,
        ) => {
            if (!isManagementSuiteEnabled()) return
            try {
                await roleManagementService.handleGuildMemberUpdate(
                    oldMember,
                    newMember,
                )
            } catch (error) {
                errorLog({
                    message: 'Error in member update handler:',
                    error,
                })
            }
        },
    )
}
