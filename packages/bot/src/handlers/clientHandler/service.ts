import {
    Client,
    GatewayIntentBits,
    Partials,
    REST,
    Routes,
    Collection,
} from 'discord.js'
import type { Player } from 'discord-player'
import { errorLog, infoLog, debugLog } from '@lucky/shared/utils'
import type { CustomClient } from '../../types'
import { config } from '@lucky/shared/config'
import { featureToggleService } from '@lucky/shared/services'
import type Command from '../../models/Command'
import type ContextMenuCommand from '../../models/ContextMenuCommand'
import { startPresenceRotation } from './presence'
import { installCommandTiming } from '../../utils/monitoring/commandTiming'
import {
    getFullCommandsGuildIds,
    splitCommandsForRegistration,
} from '../../config/hostedCommands'
import { refreshFeatureHiddenCommands } from '../../config/commandFeatureFlags'
import { refreshManagementSuite } from '../../config/managementSuite'
import { localizeCommandPayload } from '../../config/commandLocalizations'
import { modDigestSchedulerService } from '../../utils/moderation/modDigestScheduler'
import { birthdayScheduler } from '../../utils/general/birthdayScheduler'
import { recapScheduler } from '../../services/recap/recapScheduler'
import { dormantDmScheduler } from '../../services/dormantDm/dormantDm'
import { firstPlayReminderScheduler } from '../../services/onboarding/firstPlayReminder'
import { playProbeScheduler } from '../../services/playProbe/playProbe'
import { reminderScheduler } from '../../utils/general/reminderScheduler'
import { supportSessionScheduler } from '../../utils/general/supportSessionScheduler'
import { giveawayScheduler } from '../../utils/general/giveawayScheduler'
import { topggStatsScheduler } from '../../utils/general/topggStatsScheduler'
import { directoryStatsScheduler } from '../../utils/general/directoryStatsScheduler'
import { channelPurgeScheduler } from '../../utils/general/channelPurgeScheduler'
import { dataRetentionScheduler } from '../../utils/general/dataRetentionScheduler'
import { restoreSessionsOnStartup } from '../../services/musicManagement/sessionStartupRestore'
import { isStandby, whenActive } from '../../services/handover/activeLease'

let presenceControls: {
    stop: () => void
    pause: () => void
    resume: () => void
} | null = null

export function stopPresenceRotation(): void {
    if (presenceControls) {
        presenceControls.stop()
        presenceControls = null
    }
}

export async function createClient(): Promise<CustomClient> {
    try {
        const { TOKEN, CLIENT_ID } = config()

        if (!TOKEN || !CLIENT_ID) {
            throw new Error('DISCORD_TOKEN or CLIENT_ID not configured')
        }

        const client = new Client({
            intents: [
                GatewayIntentBits.Guilds,
                // Privileged intent (portal toggle verified ON, LIMITED tier):
                // required for GuildMemberAdd/Remove/Update — welcome/leave
                // messages, autoroles, and role-exclusion enforcement (#1667)
                GatewayIntentBits.GuildMembers,
                GatewayIntentBits.GuildMessages,
                GatewayIntentBits.GuildVoiceStates,
                GatewayIntentBits.GuildMessageReactions,
                // Replies typed into the one-time quiet-guild DM reach the
                // feedback channel (dormantDm.ts). Not privileged; DM
                // channels arrive uncached, hence the Channel partial.
                GatewayIntentBits.DirectMessages,
            ],
            partials: [Partials.Channel],
        }) as CustomClient

        client.commands = new Collection<string, Command>()
        client.contextMenus = new Collection<string, ContextMenuCommand>()
        client.player = null as unknown as Player
        installCommandTiming(client.rest)

        debugLog({ message: 'Discord client created successfully' })
        return client
    } catch (error) {
        errorLog({ message: 'Error creating Discord client:', error })
        throw error
    }
}

// How long the non-music ready work waits for the session restore.
export const BOOT_WORK_RESTORE_WAIT_MS = 10_000

async function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
        work.then(
            () => undefined,
            () => undefined,
        ),
        new Promise<void>((resolve) => {
            timer = setTimeout(resolve, ms)
            timer.unref?.()
        }),
    ])
    clearTimeout(timer)
}

export async function startClient({
    client,
}: {
    client: CustomClient
}): Promise<void> {
    const { TOKEN, CLIENT_ID } = config()

    if (!TOKEN || !CLIENT_ID) {
        throw new Error('DISCORD_TOKEN or CLIENT_ID not configured')
    }

    const readyPromise = new Promise<void>((resolve) => {
        const runReady = async (): Promise<void> => {
            // Restore music sessions first, in the background. On a deploy
            // the listeners hear nothing until this runs, and the command
            // registration, Twitch and RSS below took about 3.7 s in front
            // of it (2.101.0). The restore has its own error handling and
            // waits for the extractors itself.
            const restoring = restoreSessionsOnStartup(client).catch(
                (error) => {
                    errorLog({
                        message: 'Failed to restore music sessions on startup',
                        error,
                    })
                },
            )
            // Everything below is not music: it waits for the restore,
            // bounded. Run beside it, the schedulers' first ticks (recap
            // cards, stats posts, the retention sweep) shared the bot's 2
            // CPUs with the restored sessions' yt-dlp, which took 4.4 to
            // 5.2 s instead of 2.5 s (v2.107.0; the budget is 7 s of
            // silence per swap). With no session to restore it is at once.
            await settleWithin(restoring, BOOT_WORK_RESTORE_WAIT_MS)

            // Server management tools (being retired): read once per boot,
            // before their schedulers and Twitch below decide to start.
            const managementOn = await refreshManagementSuite((flag) =>
                featureToggleService.isEnabledGlobalStrict(flag),
            )

            try {
                if (client.user) {
                    infoLog({
                        message: `Bot logged in as ${client.user.tag}`,
                    })
                    presenceControls?.stop()
                    presenceControls = startPresenceRotation(client)
                }

                const rest = new REST({ version: '10' }).setToken(TOKEN)
                // A command behind a feature flag that is off (the Spotify
                // link while SPOTIFY_INTEGRATION is off) is not registered.
                await refreshFeatureHiddenCommands((flag) =>
                    featureToggleService.isEnabledGlobalStrict(flag),
                )
                const commandsData = [
                    ...client.commands.map((cmd) =>
                        localizeCommandPayload(cmd.data.toJSON()),
                    ),
                    ...client.contextMenus.map((cmd) => cmd.data.toJSON()),
                ]

                // Register globally, not per guild. Guild-scoped registration
                // only ever covered guilds already in the cache at ready, so a
                // server that added Lucky while the process was running saw no
                // slash commands at all until the next redeploy. That is what
                // failed the Top.gg review (#1885): their verification bot
                // joined after boot and found an empty command list.
                // The hosted bot registers only the music set globally (#2736).
                const { global, guildOnly } =
                    splitCommandsForRegistration(commandsData)
                await rest.put(Routes.applicationCommands(CLIENT_ID), {
                    body: global,
                })
                infoLog({
                    message: `Global commands registered: ${global.length}`,
                })
                directoryStatsScheduler.setPublicCommands(global)

                // The rest goes only to the guilds the operator lists. These
                // are explicit ids, not the ready-time cache, so a new public
                // guild never depends on this step (#1885). They are read at
                // boot: an operator guild the bot joins later, or whose PUT
                // fails, gets no non-music commands until the next restart.
                if (guildOnly.length > 0) {
                    for (const guildId of getFullCommandsGuildIds()) {
                        try {
                            await rest.put(
                                Routes.applicationGuildCommands(
                                    CLIENT_ID,
                                    guildId,
                                ),
                                { body: guildOnly },
                            )
                            infoLog({
                                message: `Guild commands registered: ${guildOnly.length}`,
                                data: { guildId },
                            })
                        } catch (error) {
                            errorLog({
                                message: 'Error registering guild commands:',
                                error,
                                data: { guildId },
                            })
                        }
                    }
                }

                // Guild-scoped copies written by earlier versions are NOT
                // cleared here on purpose. Ordering the two REST calls does not
                // order Discord's propagation: global commands are documented
                // as taking up to an hour to appear, so clearing a guild's
                // instant guild-scoped set in this same handler could leave a
                // live server with no commands at all until global caught up.
                // The one-off cleanup is `npm run commands:clear-guild` (#1886),
                // run once global registration is confirmed live.

                if (managementOn) {
                    const { startTwitchService } =
                        await import('../../twitch/index.js')
                    await startTwitchService(client)
                }

                const { startRssBridgeService } =
                    await import('../../services/RssBridgeService.js')
                await startRssBridgeService(client)
            } catch (error) {
                errorLog({
                    message: 'Error in ready handler:',
                    error,
                })
            }

            // Run the digest scheduler startup independently so an upstream
            // failure (command registration, twitch service) cannot suppress
            // weekly digests for the entire process.
            try {
                if (managementOn) modDigestSchedulerService.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start mod digest scheduler',
                    error,
                })
            }

            try {
                if (managementOn) birthdayScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start birthday scheduler',
                    error,
                })
            }

            try {
                recapScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start recap scheduler',
                    error,
                })
            }

            try {
                dormantDmScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start dormant DM scheduler',
                    error,
                })
            }

            try {
                firstPlayReminderScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start first-play reminder scheduler',
                    error,
                })
            }

            // In-process synthetic play probe (#2920): uses this client's own
            // Player, so it needs no second login and joins no voice channel.
            try {
                // No Player when the bot boots with skipPlayer: nothing to
                // probe, so do not schedule failures.
                if (client.player) playProbeScheduler.start(client.player)
            } catch (error) {
                errorLog({
                    message: 'Failed to start play probe',
                    error,
                })
            }

            try {
                if (managementOn) reminderScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start reminder scheduler',
                    error,
                })
            }

            try {
                if (managementOn) supportSessionScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start support session scheduler',
                    error,
                })
            }

            try {
                if (managementOn) giveawayScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start giveaway scheduler',
                    error,
                })
            }

            try {
                topggStatsScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start Top.gg stats scheduler',
                    error,
                })
            }

            try {
                directoryStatsScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start directory stats scheduler',
                    error,
                })
            }

            try {
                if (managementOn) channelPurgeScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start channel purge scheduler',
                    error,
                })
            }

            try {
                dataRetentionScheduler.start(client)
            } catch (error) {
                errorLog({
                    message: 'Failed to start data retention scheduler',
                    error,
                })
            }
        }

        client.once('clientReady', async () => {
            if (isStandby()) {
                // Deploy handover: logged in and warm, but another bot is
                // still the active one. Everything above (restore, command
                // registration, schedulers) waits for the deploy to hand
                // over, so the standby has no side effects until then.
                infoLog({
                    message:
                        'Handover: standby logged in, waiting to take over',
                })
                resolve()
                await whenActive()
                await runReady()
                return
            }
            await runReady()
            resolve()
        })
    })

    await client.login(TOKEN)
    await readyPromise
}
