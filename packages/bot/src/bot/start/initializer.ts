import {
    errorLog,
    infoLog,
    startHeartbeat,
    stopHeartbeat,
    warnLog,
} from '@lucky/shared/utils'
import {
    createClient,
    startClient,
    stopPresenceRotation,
} from '../../handlers/clientHandler/service'
import {
    createPlayerWithHandlers,
    setupClientVoiceHandlers,
} from '../../handlers/player'
import {
    activeLeaseHolderId,
    claimActiveLease,
    onActivation,
    releaseActiveLease,
    whenActive,
} from '../../services/handover/activeLease'
import { setCommands, setContextMenus } from '../../handlers/commandsHandler'
import { getCommands, getContextMenus } from '../../register'
import handleEvents, {
    registerInteractionHandler,
} from '../../handlers/eventHandler'
import {
    startGuildReceiver,
    stopGuildReceiver,
} from '../../services/handover/guildReceiver'
import {
    startMetricsServer,
    stopMetricsServer,
} from '../../utils/monitoring/metricsServer'
import {
    setupWebMusicHandler,
    stopWebMusicHandler,
} from '../../handlers/webMusic'
import type { CustomClient } from '../../types'
import { ConfigurationError } from '@lucky/shared/types'
import { redisClient } from '@lucky/shared/services'
import { initProviderHealth } from '../../services/musicManagement/search/providerHealth'
import { musicSessionSnapshotService } from '../../services/musicRecommendation/sessionSnapshots'
import { musicWatchdogService } from '../../services/musicManagement/watchdog'
import {
    startActiveSessionsReport,
    stopActiveSessionsReport,
} from '../../services/musicManagement/activeSessions'
import {
    startLiveSessionsPublisher,
    stopLiveSessionsPublisher,
} from '../../services/musicManagement/liveSessionsPublisher'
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
import { modDigestSchedulerService } from '../../utils/moderation/modDigestScheduler'
import { channelPurgeScheduler } from '../../utils/general/channelPurgeScheduler'
import { dataRetentionScheduler } from '../../utils/general/dataRetentionScheduler'
import { aiDevToolkitService } from '../../services/AiDevToolkitService'
import { dependencyCheckService } from '../../services/DependencyCheckService'
import { criativariaLiveNotificationService } from '../../services/CriativariaLiveNotificationService'
import { weeklyDigestService } from '../../services/WeeklyDigestService'
import { stopTwitchService } from '../../twitch'
import { stopBatchJobWorker } from '../../workers/batchJobWorker'
import { setClient } from '../clientStore'
import {
    startCommandEventBuffer,
    stopCommandEventBuffer,
} from '../../utils/monitoring/commandEventBuffer'
import { stopRssBridgeService } from '../../services/RssBridgeService'
import { prewarmSnapshotStreams } from '../../services/musicManagement/startupStreamPrewarm'
import type {
    BotInitializationOptions,
    BotInitializationResult,
    BotState,
} from './types'

/**
 * Bot initialization manager
 */
const SHUTDOWN_SNAPSHOT_TIMEOUT_MS = 5_000

export class BotInitializer {
    private client: CustomClient | null = null
    private isInitialized = false
    private state: BotState = {
        isInitialized: false,
        isConnected: false,
        isReady: false,
    }

    private async initializeRedisServices(): Promise<void> {
        // Redis only backs music pub/sub plus legacy KV stores that already
        // degrade to fallbacks (ADR 2026-05-31-redis-scope-reduction). A dead
        // Redis must not stop the bot: MusicControlService reports unhealthy
        // and web music controls degrade instead (#1280).
        const connected = await redisClient.connect()
        if (!connected) {
            warnLog({
                message:
                    'Redis unavailable at startup — continuing in degraded mode (music pub/sub disabled, non-music features unaffected)',
            })
        }
    }

    private async createDiscordClient(): Promise<void> {
        try {
            this.client = await createClient()
            setClient(this.client)
        } catch (error) {
            errorLog({ message: 'Failed to create Discord client', error })
            throw new ConfigurationError('Failed to create Discord client')
        }
    }

    private async initializePlayer(
        options: BotInitializationOptions,
        standby: boolean,
    ): Promise<void> {
        if (options.skipPlayer !== true && this.client) {
            // A standby creates the Player (its extractors take seconds to
            // register) but nothing that reacts to the voice state or touches
            // the snapshots until it takes over.
            const player = await createPlayerWithHandlers({
                client: this.client,
                clientVoiceHandlers: !standby,
            })
            this.client.player = player
            if (!standby) this.startPlayerServices()
        }
    }

    /**
     * What recovers and saves this process's own sessions. Idempotent: a
     * deploy standby starts it at its first received guild, and again at
     * its full activation.
     */
    private startSessionKeepers(): void {
        const player = this.client?.player
        if (!player) return
        musicWatchdogService.startOrphanSessionMonitor(player)
        // The per-track check runs once, 25 s after each start: a session
        // that stalls later is only caught by this scan, which re-arms any
        // live queue with something to play that is not playing.
        musicWatchdogService.startPeriodicScan(
            (guildId) => player.nodes.get(guildId) ?? null,
        )
        // Keeps each playing queue's saved position fresh, so a restart
        // resumes the track where it was instead of from 0:00 (#3151).
        musicSessionSnapshotService.startAutosave(
            () => player.nodes?.cache?.values() ?? [],
        )
    }

    /** What watches, reports and saves the live sessions. */
    private startPlayerServices(): void {
        const client = this.client
        const player = client?.player
        if (client && player) {
            this.startSessionKeepers()
            // Every 10 min: servers, live sessions and how each is going,
            // external servers apart from the owner's (activeSessions.ts).
            const liveSources = {
                guilds: () => client.guilds.cache.values(),
                queues: () => player.nodes?.cache?.values() ?? [],
            }
            startActiveSessionsReport(liveSources)
            // The same reading, every minute, for the admin panel.
            startLiveSessionsPublisher(liveSources)
        }
    }

    private async setupCommands(
        options: BotInitializationOptions,
    ): Promise<void> {
        if (options.skipCommands !== true && this.client) {
            const commands = await getCommands()
            await setCommands({ client: this.client, commands })

            const contextMenus = await getContextMenus()
            await setContextMenus({ client: this.client, contextMenus })
        }
    }

    private setupEventHandlers(options: BotInitializationOptions): void {
        if (options.skipEvents !== true && this.client) {
            handleEvents(this.client)
        }
    }

    /** What a standby registers before it logs in. */
    private prepareStandby(options: BotInitializationOptions): void {
        // Per-guild handover: the standby answers the guilds handed to it
        // before it takes over whole (registered once, the full event setup
        // at the activation skips it).
        if (options.skipEvents !== true && this.client) {
            registerInteractionHandler(this.client)
        }
        // Runs inside the activation, before the ready work (session
        // restore) starts, so the restored sessions have their handlers
        // from the first event.
        onActivation(() => {
            // Active now: the old bot is gone, no guild comes one by one.
            void stopGuildReceiver()
            if (!this.client) return
            // The old bot saved its sessions before it let the lease go:
            // warm their streams while the restore rejoins.
            if (options.skipPlayer !== true) {
                void prewarmSnapshotStreams()
            }
            if (this.client.player) {
                setupClientVoiceHandlers(this.client)
                this.startPlayerServices()
            }
            this.setupEventHandlers(options)
        })
    }

    /**
     * Logged in and warm: takes guilds one by one from the old bot at their
     * track boundaries (guildReceiver.ts) until the deploy wakes this standby.
     */
    private async waitAsStandby(
        options: BotInitializationOptions,
    ): Promise<void> {
        const client = this.client
        if (options.skipPlayer !== true && client?.player) {
            const started = await startGuildReceiver(
                client,
                activeLeaseHolderId(),
                undefined,
                () => {
                    // The first guild handed over: keep it safe before the
                    // full activation (kick detection, stage speaker,
                    // watchdog, autosave). Both are no-ops at activation.
                    setupClientVoiceHandlers(client)
                    this.startSessionKeepers()
                },
            )
            // Web dashboard commands for the guilds handed to this standby
            // (the handler answers only those, see webCommandOwnership).
            if (started) await setupWebMusicHandler(client)
        }
        await whenActive()
    }

    private setInitializationState(): void {
        this.isInitialized = true
        this.state = {
            isInitialized: true,
            isConnected: true,
            isReady: true,
            startTime: Date.now(),
        }
    }

    async initializeBot(
        options: BotInitializationOptions = {},
    ): Promise<BotInitializationResult> {
        if (this.isInitialized && this.client) {
            infoLog({
                message: 'Bot already initialized, skipping initialization',
            })
            return {
                success: true,
                client: this.client,
            }
        }

        try {
            infoLog({ message: 'Starting bot initialization...' })
            // Re-arm the buffer: shutdown() leaves it stopped.
            startCommandEventBuffer()

            await this.initializeRedisServices()
            // Deploy handover: with another bot active, this one boots as a
            // standby and takes over when the deploy asks (activeLease.ts).
            const standby = (await claimActiveLease()) === 'standby'
            // Before the login: the restored sessions' first tracks start
            // their yt-dlp now instead of after rejoining the call. A
            // standby's saved tracks are stale until the old bot stops.
            if (options.skipPlayer !== true && !standby) {
                void prewarmSnapshotStreams()
            }
            await initProviderHealth()
            await this.createDiscordClient()
            await this.initializePlayer(options, standby)
            await this.setupCommands(options)
            if (standby) {
                this.prepareStandby(options)
            } else {
                this.setupEventHandlers(options)
            }
            if (this.client) {
                await startClient({ client: this.client })
                startMetricsServer(this.client)
                if (standby) await this.waitAsStandby(options)
                await setupWebMusicHandler(this.client)
                weeklyDigestService.start(this.client)
                startHeartbeat({
                    serviceName: 'bot',
                    isReady: () => this.client?.isReady() ?? false,
                })
            }
            this.setInitializationState()

            infoLog({ message: 'Bot initialization completed successfully' })
            if (!this.client) {
                throw new Error('Client not initialized')
            }
            return {
                success: true,
                client: this.client,
            }
        } catch (error) {
            errorLog({ message: 'Bot initialization failed:', error })

            // Tear down any client that may have been created during this call.
            // Due to the early-return guard at function entry, any non-null
            // this.client here was necessarily created by this failed call.
            if (this.client) {
                try {
                    musicWatchdogService.stopOrphanSessionMonitor()
                    await this.shutdown()
                } catch (shutdownError) {
                    errorLog({
                        message:
                            'Error during cleanup after initialization failure:',
                        error: shutdownError,
                    })
                }
            } else {
                // Claimed before the client existed: let it go, or a later
                // boot would wait on a lease nobody renews until it expires.
                await releaseActiveLease()
            }

            return {
                success: false,
                error: error instanceof Error ? error.message : 'Unknown error',
            }
        }
    }

    getClient(): CustomClient | null {
        return this.client
    }

    getState(): BotState {
        return { ...this.state }
    }

    isBotInitialized(): boolean {
        return this.isInitialized
    }

    private runShutdownStep(message: string, step: () => void): void {
        try {
            step()
        } catch (error) {
            errorLog({ message, error })
        }
    }

    /**
     * Persist every live queue before the client is destroyed. The voice
     * teardown handlers save asynchronously and process.exit(0) can cut them
     * off, so shutdown awaits the saves itself, bounded so a slow DB cannot
     * block exit.
     */
    private async saveMusicSnapshots(): Promise<void> {
        const queues = Array.from(
            this.client?.player?.nodes?.cache?.values() ?? [],
        )
        if (queues.length === 0) return
        let timer: NodeJS.Timeout | undefined
        const timeout = new Promise<void>((resolve) => {
            timer = setTimeout(() => {
                warnLog({ message: 'Snapshot save on shutdown timed out' })
                resolve()
            }, SHUTDOWN_SNAPSHOT_TIMEOUT_MS)
        })
        const saves = Promise.allSettled(
            queues.map((queue) =>
                musicSessionSnapshotService.saveSnapshot(queue),
            ),
        ).then(() => undefined)
        try {
            await Promise.race([saves, timeout])
        } finally {
            if (timer) clearTimeout(timer)
        }
    }

    async shutdown(): Promise<void> {
        // Stop presence rotation first (following #1157 pattern), then all
        // long-lived timers/intervals, in this exact order.
        const stepsBeforeBatchWorker: Array<[string, () => void]> = [
            ['Error stopping presence rotation:', stopPresenceRotation],
            ['Error stopping web music handler:', stopWebMusicHandler],
            [
                'Error stopping birthday scheduler:',
                () => birthdayScheduler.stop(),
            ],
            ['Error stopping recap scheduler:', () => recapScheduler.stop()],
            [
                'Error stopping dormant DM scheduler:',
                () => dormantDmScheduler.stop(),
            ],
            [
                'Error stopping first-play reminder scheduler:',
                () => firstPlayReminderScheduler.stop(),
            ],
            ['Error stopping play probe:', () => playProbeScheduler.stop()],
            [
                'Error stopping support session scheduler:',
                () => supportSessionScheduler.stop(),
            ],
            [
                'Error stopping reminder scheduler:',
                () => reminderScheduler.stop(),
            ],
            [
                'Error stopping giveaway scheduler:',
                () => giveawayScheduler.stop(),
            ],
            [
                'Error stopping Top.gg stats scheduler:',
                () => topggStatsScheduler.stop(),
            ],
            [
                'Error stopping directory stats scheduler:',
                () => directoryStatsScheduler.stop(),
            ],
            [
                'Error stopping mod digest scheduler:',
                () => modDigestSchedulerService.stop(),
            ],
            [
                'Error stopping channel purge scheduler:',
                () => channelPurgeScheduler.stop(),
            ],
            [
                'Error stopping data retention scheduler:',
                () => dataRetentionScheduler.stop(),
            ],
            [
                'Error stopping AI dev toolkit service:',
                () => aiDevToolkitService.stop(),
            ],
            [
                'Error stopping dependency check service:',
                () => dependencyCheckService.stop(),
            ],
            [
                'Error stopping Criativaria live notification service:',
                () => criativariaLiveNotificationService.stop(),
            ],
            [
                'Error stopping weekly digest service:',
                () => weeklyDigestService.stop(),
            ],
            ['Error stopping heartbeat service:', stopHeartbeat],
            ['Error stopping Twitch service:', stopTwitchService],
        ]
        for (const [message, step] of stepsBeforeBatchWorker) {
            this.runShutdownStep(message, step)
        }

        try {
            await stopBatchJobWorker()
        } catch (error) {
            errorLog({
                message: 'Error stopping batch job worker:',
                error,
            })
        }

        const stepsAfterBatchWorker: Array<[string, () => void]> = [
            ['Error stopping RSS Bridge service:', stopRssBridgeService],
            [
                'Error stopping watchdog orphan-session monitor:',
                () => musicWatchdogService.stopOrphanSessionMonitor(),
            ],
            ['Error stopping live sessions report:', stopActiveSessionsReport],
            [
                'Error stopping live sessions publisher:',
                stopLiveSessionsPublisher,
            ],
            [
                'Error stopping watchdog periodic scan:',
                () => musicWatchdogService.stopPeriodicScan(),
            ],
            [
                'Error stopping snapshot autosave:',
                () => musicSessionSnapshotService.stopAutosave(),
            ],
        ]
        for (const [message, step] of stepsAfterBatchWorker) {
            this.runShutdownStep(message, step)
        }

        await this.saveMusicSnapshots()
        // The voice teardown in client.destroy() below would save each queue
        // again at position 0 (sessionSnapshots.ts freeze).
        musicSessionSnapshotService.freeze()

        if (this.client) {
            try {
                this.client.removeAllListeners()
                await this.client.destroy()
                infoLog({ message: 'Bot shutdown completed' })
            } catch (error) {
                errorLog({ message: 'Error during bot shutdown:', error })
            } finally {
                // Always clear the client + state, even if destroy() threw —
                // the client is being discarded, so leaving stale state would
                // block re-initialization.
                this.client = null
                this.isInitialized = false
                this.state = {
                    isInitialized: false,
                    isConnected: false,
                    isReady: false,
                }
            }
        }
        // A standby removed by the deploy stops announcing itself, so the
        // old bot stops handing guilds to it.
        try {
            await stopGuildReceiver()
        } catch (error) {
            errorLog({ message: 'Error stopping guild receiver:', error })
        }
        // Last, after the sessions were saved and the gateway closed: a
        // standby waiting on the lease must not join a call this bot is
        // still in.
        await releaseActiveLease()
        // After client.destroy() so no new interactions can enqueue events.
        try {
            await stopCommandEventBuffer()
        } catch (error) {
            errorLog({ message: 'Error flushing command events:', error })
        }
        try {
            await stopMetricsServer()
        } catch (error) {
            errorLog({ message: 'Error stopping metrics server:', error })
        }
    }
}
