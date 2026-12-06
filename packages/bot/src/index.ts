import { ensureEnvironment } from '@lucky/shared/config'
import {
    onRestartReleased,
    requestRestartAtBoundary,
} from './services/musicManagement/restartDrain'
import {
    announceRestartToListeners,
    clearRestartNotices,
} from './services/musicManagement/restartNotice'
import {
    startSwapPlanLog,
    stopSwapPlanLog,
} from './services/musicManagement/swapPlanFacts'
import { suppressLeaveNotices } from './services/musicManagement/leaveNotice'
import { requestActivation } from './services/handover/activeLease'
import { startGuildMigration } from './services/handover/guildHandover'
import {
    setupErrorHandlers,
    flushSentry,
    initializeSentry,
    debugLog,
    errorLog,
    infoLog,
    installSpotifyGate,
    sanitizeErrorMessage,
    sanitizeStack,
} from '@lucky/shared/utils'
import { initializeBot, shutdown as shutdownBot } from './bot/start'
import { dependencyCheckService } from './services/DependencyCheckService'
import { installExitDiagnostics } from './utils/monitoring/exitDiagnostics'

// Installed when this module's body starts, so every exit from here on
// (startup in main() included) leaves its code and cause (#3036). An exit
// while the imports above are still evaluating is not covered.
const exitDiagnostics = installExitDiagnostics()

let isShuttingDown = false

async function gracefulShutdown(signal: string): Promise<void> {
    if (isShuttingDown) {
        debugLog({ message: `${signal} already in progress, ignoring` })
        return
    }

    isShuttingDown = true
    // Shutting down tears every voice connection down: not a leave to explain.
    suppressLeaveNotices()
    exitDiagnostics.noteSignal(signal)
    infoLog({ message: `Received ${signal}, initiating graceful shutdown...` })

    try {
        await shutdownBot()
        debugLog({ message: 'Bot shutdown completed' })
    } catch (error) {
        errorLog({ message: `Error during ${signal} shutdown:`, error })
    }

    try {
        await flushSentry(3000)
    } catch (error) {
        errorLog({ message: 'Error flushing Sentry:', error })
    }

    process.exit(0)
}

async function onRestartSignal(): Promise<void> {
    try {
        if (await startGuildMigration()) return
    } catch (error) {
        errorLog({ message: 'Guild handover: could not start', error })
    }
    if (requestRestartAtBoundary()) {
        void announceRestartToListeners()
        startSwapPlanLog()
    }
}

async function main(): Promise<void> {
    // Every request to api.spotify.com goes through one gate that shares the
    // 429 block with the backend and caps bursts (spotifyGate.ts).
    installSpotifyGate('bot')
    // Before the first await, so a signal during startup is still logged.
    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
    process.on('SIGINT', () => gracefulShutdown('SIGINT'))
    // The deploy watcher asks for a restart between songs (restartDrain.ts).
    // Registered here, before any await: Node's default for SIGUSR2 is to
    // exit, which would turn the request into an abrupt restart.
    // Listeners get a short note in the panel's chat, so the pause before
    // their next song does not look like a bug (restartNotice.ts).
    // With a deploy standby ready, each guild moves to it at its own next
    // track instead (guildHandover.ts); without one, the hold as before.
    process.on('SIGUSR2', () => {
        void onRestartSignal()
    })
    onRestartReleased(() => {
        void clearRestartNotices()
        stopSwapPlanLog()
    })
    // Deploy handover: the deploy stopped the old bot and asks this standby
    // to take over (activeLease.ts). SIGWINCH because its default is to do
    // nothing, so an older bot that gets it by mistake keeps playing.
    process.on('SIGWINCH', () => {
        requestActivation()
    })

    await ensureEnvironment()
    // A signal during the await above already started the shutdown.
    if (isShuttingDown) return

    setupErrorHandlers()
    initializeSentry({
        appName: 'lucky',
        serviceName: 'bot',
        // || not ??: compose sets SENTRY_RELEASE to "" when unset, which is
        // not nullish and would block the COMMIT_SHA fallback (#release-empty)
        release: process.env.SENTRY_RELEASE || process.env.COMMIT_SHA,
        serverName: process.env.SENTRY_SERVER_NAME ?? process.env.HOSTNAME,
        environment: process.env.SENTRY_ENVIRONMENT,
        tags: {
            runtime: 'discord-bot',
        },
    })

    if (process.env.DEPENDENCY_CHECK_ENABLED === 'true') {
        dependencyCheckService.start()
    }

    debugLog({
        message: `Starting bot in environment: ${process.env.NODE_ENV ?? 'default'}`,
    })

    const result = await initializeBot()
    if (!result.success) {
        // Throw into main().catch (Sentry flush + exit(1)) — returning here
        // leaves a zombie process the restart policy can never revive (#1649)
        throw new Error(result.error ?? 'Bot initialization failed')
    }
}

main().catch(async (error: unknown) => {
    errorLog({ message: 'Failed to start bot:', error })
    if (error instanceof Error) {
        errorLog({ message: 'Error name:', data: error.name })
        errorLog({ message: 'Error message:', data: error.message })
        errorLog({
            message: 'Error stack (sanitized):',
            data: sanitizeStack(error) ?? sanitizeErrorMessage(error),
        })
    }

    // A signal already started gracefulShutdown(), which flushes and exits;
    // exiting here would cut its shutdownBot() short.
    if (isShuttingDown) return

    try {
        await flushSentry(3000)
    } finally {
        process.exit(1)
    }
})
