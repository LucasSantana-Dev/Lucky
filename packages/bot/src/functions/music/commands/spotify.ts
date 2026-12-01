import crypto from 'node:crypto'
import { SlashCommandBuilder } from '@discordjs/builders'
import { ChatInputCommandInteraction } from 'discord.js'
import Command from '../../../models/Command'
import { interactionReply } from '../../../utils/general/interactionReply'
import {
    createErrorEmbed,
    createWarningEmbed,
} from '../../../utils/general/embeds'
import { buildPlatformAttribEmbed } from '../../../utils/general/responseEmbeds'
import { isSpotifyConfigured } from '../../../spotify'
import {
    featureToggleService,
    spotifyLinkService,
} from '@lucky/shared/services'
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
        process.env.SPOTIFY_LINK_SECRET || process.env.WEBAPP_SESSION_SECRET
    if (!secret) return null
    const state = encodeState(discordId, secret)
    return `${base}/api/spotify/connect?state=${encodeURIComponent(state)}`
}

async function handleSpotifyLink(
    interaction: ChatInputCommandInteraction,
    discordId: string,
): Promise<void> {
    const url = getConnectUrl(discordId)
    if (!url) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        'Cannot generate link',
                        'WEBAPP_BACKEND_URL (fallback: WEBAPP_REDIRECT_URI) or SPOTIFY_LINK_SECRET / WEBAPP_SESSION_SECRET is not set. Ask the server owner to configure the web app.',
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }
    const t = await translatorForInteraction(interaction)
    const embed = buildPlatformAttribEmbed('spotify', {
        title: t('music.commands.link.title', { service: 'Spotify' }),
        description: t('music.commands.link.description', {
            service: 'Spotify',
            benefit: t('music.commands.spotify.benefit'),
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
}

async function handleSpotifyUnlink(
    interaction: ChatInputCommandInteraction,
    discordId: string,
): Promise<void> {
    const link = await spotifyLinkService.getByDiscordId(discordId)
    const t = await translatorForInteraction(interaction)
    if (!link) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.notLinked'),
                        t('music.commands.spotify.notLinked'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const ok = await spotifyLinkService.unlink(discordId)
    if (!ok) {
        await interactionReply({
            interaction,
            content: {
                embeds: [
                    createErrorEmbed(
                        t('music.common.error'),
                        t('music.commands.spotify.unlinkFailed'),
                    ),
                ],
                ephemeral: true,
            },
        })
        return
    }

    const embed = buildPlatformAttribEmbed('spotify', {
        title: t('music.commands.spotify.unlinkedTitle'),
        description: t('music.commands.spotify.unlinked'),
    })
    await interactionReply({
        interaction,
        content: {
            embeds: [embed],
            ephemeral: true,
        },
    })
}

async function handleSpotifyStatus(
    interaction: ChatInputCommandInteraction,
    discordId: string,
): Promise<void> {
    const link = await spotifyLinkService.getByDiscordId(discordId)
    const t = await translatorForInteraction(interaction)
    if (link) {
        const description = link.spotifyUsername
            ? t('music.commands.spotify.linkedAs', {
                  username: link.spotifyUsername,
              })
            : t('music.commands.spotify.linked')
        const embed = buildPlatformAttribEmbed('spotify', {
            title: t('music.commands.spotify.linkedTitle'),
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
                        t('music.commands.spotify.notLinkedHint'),
                    ),
                ],
                ephemeral: true,
            },
        })
    }
}

export default new Command({
    data: new SlashCommandBuilder()
        .setName('spotify')
        .setDescription(
            'Connect your Spotify account for personalized music recommendations',
        )
        .addSubcommand((sub) =>
            sub
                .setName('link')
                .setDescription('Get a link to connect your Spotify account'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('unlink')
                .setDescription('Disconnect your Spotify account'),
        )
        .addSubcommand((sub) =>
            sub
                .setName('status')
                .setDescription('Check if your Spotify account is linked'),
        ),
    category: 'music',
    execute: async ({ interaction }) => {
        const subcommand = interaction.options.getSubcommand()
        const discordId = interaction.user.id

        // Registration already drops /spotify while the flag is off; this
        // covers a flag switched off after boot and guild overrides.
        const enabled = await featureToggleService.isEnabled(
            'SPOTIFY_INTEGRATION',
            { userId: discordId, guildId: interaction.guildId ?? undefined },
        )
        if (!enabled) {
            const t = await translatorForInteraction(interaction)
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createWarningEmbed(
                            t('music.common.featureUnavailable'),
                            t('general.errors.featureDisabled'),
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        if (!isSpotifyConfigured()) {
            await interactionReply({
                interaction,
                content: {
                    embeds: [
                        createErrorEmbed(
                            'Spotify not configured',
                            'The bot does not have Spotify API keys set. Ask the server owner to configure SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.',
                        ),
                    ],
                    ephemeral: true,
                },
            })
            return
        }

        if (subcommand === 'link') {
            await handleSpotifyLink(interaction, discordId)
            return
        }

        if (subcommand === 'unlink') {
            await handleSpotifyUnlink(interaction, discordId)
            return
        }

        if (subcommand === 'status') {
            await handleSpotifyStatus(interaction, discordId)
        }
    },
})
