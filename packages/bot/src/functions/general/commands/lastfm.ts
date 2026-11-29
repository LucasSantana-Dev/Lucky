import crypto from 'node:crypto'
import { SlashCommandBuilder } from '@discordjs/builders'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import { createErrorEmbed } from '../../../utils/general/embeds'
import { buildPlatformAttribEmbed } from '../../../utils/general/responseEmbeds'
import { isLastFmConfigured } from '../../../lastfm'
import { lastFmLinkService } from '@lucky/shared/services'
import { translatorForInteraction } from '../../../i18n/translatorForInteraction'

function encodeState(discordId: string, secret: string): string {
    const payload = Buffer.from(discordId, 'utf8').toString('base64url')
    const sig = crypto
        .createHmac('sha256', secret)
        .update(discordId, 'utf8')
        .digest('hex')
    return `${payload}.${sig}`
}

function getAbsoluteOrigin(rawUrl?: string): string | null {
    const value = rawUrl?.trim()
    if (!value) return null
    try {
        const parsed = new URL(value)
        const isHttp =
            parsed.protocol === 'http:' || parsed.protocol === 'https:'
        if (!isHttp) return null
        if (parsed.hostname.toLowerCase() === 'nexus.lucassantana.tech')
            return null
        return parsed.origin
    } catch {
        return null
    }
}

function getConnectUrl(discordId: string): string | null {
    const base =
        getAbsoluteOrigin(process.env.WEBAPP_BACKEND_URL) ||
        getAbsoluteOrigin(process.env.WEBAPP_REDIRECT_URI)
    if (!base) return null
    const secret =
        process.env.LASTFM_LINK_SECRET || process.env.WEBAPP_SESSION_SECRET
    if (!secret) return null
    const state = encodeState(discordId, secret)
    return `${base}/api/lastfm/connect?state=${encodeURIComponent(state)}`
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('lastfm')
        .setDescription(
            'Connect your Last.fm account to scrobble tracks you request',
        )
        .addSubcommand((sub) =>
            sub
                .setName('link')
                .setDescription('Get a link to connect your Last.fm account'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('status')
                .setDescription('Check if your Last.fm account is linked'),
        ),
    category: 'general',
    execute: async ({ interaction }) => {
        const subcommand = interaction.options.getSubcommand()
        const discordId = interaction.user.id

        if (!isLastFmConfigured()) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            'Last.fm not configured',
                            'The bot does not have Last.fm API keys set. Ask the server owner to configure LASTFM_API_KEY and LASTFM_API_SECRET.',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        if (subcommand === 'link') {
            const url = getConnectUrl(discordId)
            if (!url) {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                'Cannot generate link',
                                'WEBAPP_BACKEND_URL (fallback: WEBAPP_REDIRECT_URI) or LASTFM_LINK_SECRET / WEBAPP_SESSION_SECRET is not set. Ask the server owner to configure the web app.',
                            ),
                        ],
                        ephemeral: true,
                    },
                })
                return
            }
            const t = await translatorForInteraction(interaction)
            const embed = buildPlatformAttribEmbed('lastfm', {
                title: t('music.commands.link.title', { service: 'Last.fm' }),
                description: t('music.commands.link.description', {
                    service: 'Last.fm',
                    benefit: t('music.commands.lastfm.benefit'),
                    url,
                }),
            })
            await interactionReply({
                interaction,
                content: {
                    embeds: [embed],
                    ephemeral: true,
                },
            })
            return
        }

        if (subcommand === 'status') {
            const link = await lastFmLinkService.getByDiscordId(discordId)
            const t = await translatorForInteraction(interaction)
            if (link) {
                const description = link.lastFmUsername
                    ? t('music.commands.lastfm.linkedAs', {
                          username: link.lastFmUsername,
                      })
                    : t('music.commands.lastfm.linked')
                const embed = buildPlatformAttribEmbed('lastfm', {
                    title: t('music.commands.lastfm.linkedTitle'),
                    description,
                })
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [embed],
                        ephemeral: true,
                    },
                })
            } else {
                await interactionReply({
                    interaction,
                    content: {
                        embeds: [
                            createErrorEmbed(
                                t('music.common.notLinked'),
                                t('music.commands.lastfm.notLinkedHint'),
                            ),
                        ],
                        ephemeral: true,
                    },
                })
            }
        }
    },
})
