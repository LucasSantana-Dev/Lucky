import { getPrismaClient } from '../utils/database/prismaClient'
import { infoLog, errorLog } from '../utils/general/log'

/**
 * Extracts structured Prisma error fields (`code` + `meta`) for logging.
 * `KnownRequestError.message` is truncated and hides the offending field; the
 * code (e.g. P2003 FK violation) + meta carry the real cause. Returns undefined
 * for non-Prisma errors.
 */
function prismaErrorMeta(error: unknown): Record<string, unknown> | undefined {
    if (error && typeof error === 'object' && 'code' in error) {
        const e = error as { code?: unknown; meta?: unknown }
        return { prismaCode: e.code, prismaMeta: e.meta }
    }
    return undefined
}

/** Guild-specific music and command settings. */
export interface GuildSettings {
    guildId: string
    defaultVolume: number
    maxQueueSize: number
    autoPlayEnabled: boolean
    autoplayMode?: 'similar' | 'discover' | 'popular'
    autoplayGenres?: string[]
    blockSertanejo?: boolean
    repeatMode: number
    shuffleEnabled: boolean
    prefix: string
    embedColor: string
    language: string
    allowPlaylists: boolean
    allowSpotify: boolean
    commandCooldown: number
    djRoleId?: string
    idleTimeoutMinutes?: number
    voteSkipThreshold?: number
    /** 24/7 mode: stay in the voice channel when the queue ends or empties. */
    stayConnected?: boolean
    /** Fade in at a track's start and out over its last seconds. */
    transitionFade?: boolean
    supportCategoryId?: string
    supportAgentRoleId?: string
    createdAt: Date
    updatedAt: Date
}

/**
 * Partial write for {@link GuildSettingsService.setGuildSettings}.
 * `undefined` omits the column; `null` clears a nullable string column in Postgres.
 */
export type GuildSettingsPatch = Omit<
    Partial<GuildSettings>,
    'djRoleId' | 'supportCategoryId' | 'supportAgentRoleId'
> & {
    djRoleId?: string | null
    supportCategoryId?: string | null
    supportAgentRoleId?: string | null
}

/** Autoplay recommendation counter tracking for a guild. */
export interface AutoplayCounter {
    guildId: string
    count: number
    lastReset: Date
}

/**
 * Columns `toPrismaData` will copy from a partial write. Shared with the
 * backend route schema (`routes/guildSettings.ts`) so a dashboard field can
 * never be exposed without this service knowing how to persist it, and vice
 * versa — the route's zod schema keys must all appear here.
 */
export const GUILD_SETTINGS_EDITABLE_FIELDS = [
    'defaultVolume',
    'maxQueueSize',
    'autoPlayEnabled',
    'autoplayMode',
    'autoplayGenres',
    'blockSertanejo',
    'repeatMode',
    'shuffleEnabled',
    'prefix',
    'embedColor',
    'language',
    'allowPlaylists',
    'allowSpotify',
    'commandCooldown',
    'djRoleId',
    'supportCategoryId',
    'supportAgentRoleId',
    'idleTimeoutMinutes',
    'voteSkipThreshold',
    'stayConnected',
    'transitionFade',
] as const satisfies readonly (keyof GuildSettingsPatch)[]

/**
 * Manages guild settings + per-guild music counters, all in Postgres.
 *
 * Settings are the `guild_settings` table (Postgres is the source of truth, read
 * directly per call — no cache; single-instance + local DB makes that cheap and
 * always fresh). Autoplay/repeat counters live in `guild_counters`. Rate-limit
 * cooldowns are ephemeral and held in-process.
 */
export class GuildSettingsService {
    /** Ephemeral per-`guild:command` last-use epoch ms for rate limiting. */
    private readonly rateLimits = new Map<string, number>()

    private getDefaultSettings(): GuildSettings {
        return {
            guildId: '',
            defaultVolume: 50,
            maxQueueSize: 100,
            autoPlayEnabled: true,
            autoplayMode: 'similar',
            autoplayGenres: [],
            blockSertanejo: true,
            repeatMode: 0,
            shuffleEnabled: false,
            prefix: '/',
            embedColor: '0x5865F2',
            language: 'en',
            allowPlaylists: true,
            allowSpotify: true,
            commandCooldown: 3,
            djRoleId: undefined,
            idleTimeoutMinutes: 0,
            voteSkipThreshold: 50,
            stayConnected: false,
            transitionFade: true,
            createdAt: new Date(),
            updatedAt: new Date(),
        }
    }

    /** Maps a `guild_settings` row to the public GuildSettings shape. */
    private rowToSettings(row: {
        guildId: string
        defaultVolume: number
        maxQueueSize: number
        autoPlayEnabled: boolean
        autoplayMode: string
        autoplayGenres: string[]
        blockSertanejo: boolean
        repeatMode: number
        shuffleEnabled: boolean
        prefix: string | null
        embedColor: string | null
        language: string
        allowPlaylists: boolean
        allowSpotify: boolean
        commandCooldown: number
        djRoleId: string | null
        idleTimeoutMinutes: number | null
        voteSkipThreshold: number | null
        stayConnected?: boolean | null
        transitionFade?: boolean | null
        supportCategoryId: string | null
        supportAgentRoleId: string | null
        createdAt: Date
        updatedAt: Date
    }): GuildSettings {
        const defaults = this.getDefaultSettings()
        return {
            guildId: row.guildId,
            defaultVolume: row.defaultVolume,
            maxQueueSize: row.maxQueueSize,
            autoPlayEnabled: row.autoPlayEnabled,
            autoplayMode: row.autoplayMode as GuildSettings['autoplayMode'],
            autoplayGenres: row.autoplayGenres,
            blockSertanejo: row.blockSertanejo ?? defaults.blockSertanejo,
            repeatMode: row.repeatMode,
            shuffleEnabled: row.shuffleEnabled,
            prefix: row.prefix ?? defaults.prefix,
            embedColor: row.embedColor ?? defaults.embedColor,
            language: row.language,
            allowPlaylists: row.allowPlaylists,
            allowSpotify: row.allowSpotify,
            commandCooldown: row.commandCooldown,
            djRoleId: row.djRoleId ?? undefined,
            idleTimeoutMinutes: row.idleTimeoutMinutes ?? 0,
            voteSkipThreshold: row.voteSkipThreshold ?? 50,
            stayConnected: row.stayConnected ?? false,
            transitionFade: row.transitionFade ?? true,
            supportCategoryId: row.supportCategoryId ?? undefined,
            supportAgentRoleId: row.supportAgentRoleId ?? undefined,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
        }
    }

    /**
     * Translates the public settings shape into Prisma column data, omitting
     * undefined keys (so a partial update only touches the fields provided, and
     * never clobbers birthday columns this service doesn't own). Explicit `null`
     * is kept so nullable columns (DJ role, ticket category/role) can be cleared.
     */
    private toPrismaData(
        settings: GuildSettingsPatch,
    ): Record<string, unknown> {
        const data: Record<string, unknown> = {}
        for (const key of GUILD_SETTINGS_EDITABLE_FIELDS) {
            if (settings[key] !== undefined) data[key] = settings[key]
        }
        return data
    }

    /**
     * Like {@link getGuildSettings}, but a database error throws instead of
     * returning null, so a caller that caches can tell "no row" (defaults)
     * from "could not read".
     */
    async findGuildSettings(guildId: string): Promise<GuildSettings | null> {
        const prisma = getPrismaClient()
        const row = await prisma.guildSettings.findUnique({
            where: { guildId },
        })
        return row ? this.rowToSettings(row) : null
    }

    /** Retrieves guild settings from Postgres (source of truth). */
    async getGuildSettings(guildId: string): Promise<GuildSettings | null> {
        try {
            return await this.findGuildSettings(guildId)
        } catch (error) {
            errorLog({ message: 'Failed to get guild settings', error })
            return null
        }
    }

    /** Upserts guild settings (create with defaults+patch, or update in place). */
    async setGuildSettings(
        guildId: string,
        settings: GuildSettingsPatch,
    ): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            const data = this.toPrismaData(settings)
            await prisma.guildSettings.upsert({
                where: { guildId },
                create: { guildId, ...data },
                update: data,
            })
            infoLog({ message: `Updated guild settings for ${guildId}` })
            return true
        } catch (error) {
            errorLog({
                message: 'Failed to set guild settings',
                error,
                data: { guildId },
            })
            return false
        }
    }

    /**
     * Updates guild settings, merging with existing values. Identical to
     * setGuildSettings now that Postgres upsert handles the merge per-column;
     * kept as a distinct method for the existing call sites.
     */
    async updateGuildSettings(
        guildId: string,
        updates: GuildSettingsPatch,
    ): Promise<boolean> {
        return this.setGuildSettings(guildId, updates)
    }

    /** Deletes a guild's settings row. */
    async deleteGuildSettings(guildId: string): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            await prisma.guildSettings.deleteMany({ where: { guildId } })
            infoLog({ message: `Deleted guild settings for ${guildId}` })
            return true
        } catch (error) {
            errorLog({ message: 'Failed to delete guild settings', error })
            return false
        }
    }

    /** Gets the autoplay recommendation counter for a guild. */
    async getAutoplayCounter(guildId: string): Promise<AutoplayCounter | null> {
        try {
            const prisma = getPrismaClient()
            const row = await prisma.guildCounter.findUnique({
                where: { guildId },
            })
            if (!row) return null
            return {
                guildId,
                count: row.autoplayCount,
                lastReset: row.autoplayLastReset,
            }
        } catch (error) {
            errorLog({ message: 'Failed to get autoplay counter', error })
            return null
        }
    }

    /** Sets the autoplay recommendation counter for a guild. */
    async setAutoplayCounter(
        guildId: string,
        counter: AutoplayCounter,
    ): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            await prisma.guildCounter.upsert({
                where: { guildId },
                create: {
                    guildId,
                    autoplayCount: counter.count,
                    autoplayLastReset: counter.lastReset,
                },
                update: {
                    autoplayCount: counter.count,
                    autoplayLastReset: counter.lastReset,
                },
            })
            return true
        } catch (error) {
            errorLog({ message: 'Failed to set autoplay counter', error })
            return false
        }
    }

    /** Increments and returns the autoplay counter for a guild. */
    async incrementAutoplayCounter(guildId: string): Promise<number> {
        try {
            const prisma = getPrismaClient()
            const row = await prisma.guildCounter.upsert({
                where: { guildId },
                create: { guildId, autoplayCount: 1 },
                update: { autoplayCount: { increment: 1 } },
            })
            return row.autoplayCount
        } catch (error) {
            errorLog({ message: 'Failed to increment autoplay counter', error })
            return 0
        }
    }

    /** Resets the autoplay counter for a guild to zero. */
    async resetAutoplayCounter(guildId: string): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            const now = new Date()
            await prisma.guildCounter.upsert({
                where: { guildId },
                create: { guildId, autoplayCount: 0, autoplayLastReset: now },
                update: { autoplayCount: 0, autoplayLastReset: now },
            })
            return true
        } catch (error) {
            errorLog({
                message: 'Failed to reset autoplay counter',
                error,
                data: prismaErrorMeta(error),
            })
            return false
        }
    }

    /** Gets the repeat counter for a guild. */
    async getRepeatCount(guildId: string): Promise<number> {
        try {
            const prisma = getPrismaClient()
            const row = await prisma.guildCounter.findUnique({
                where: { guildId },
            })
            return row?.repeatCount ?? 0
        } catch (error) {
            errorLog({ message: 'Failed to get repeat count', error })
            return 0
        }
    }

    /** Sets the repeat counter for a guild. */
    async setRepeatCount(guildId: string, count: number): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            await prisma.guildCounter.upsert({
                where: { guildId },
                create: { guildId, repeatCount: count },
                update: { repeatCount: count },
            })
            return true
        } catch (error) {
            errorLog({ message: 'Failed to set repeat count', error })
            return false
        }
    }

    /** Increments and returns the repeat counter for a guild. */
    async incrementRepeatCount(guildId: string): Promise<number> {
        try {
            const prisma = getPrismaClient()
            const row = await prisma.guildCounter.upsert({
                where: { guildId },
                create: { guildId, repeatCount: 1 },
                update: { repeatCount: { increment: 1 } },
            })
            return row.repeatCount
        } catch (error) {
            errorLog({ message: 'Failed to increment repeat count', error })
            return 0
        }
    }

    /** Resets the repeat counter for a guild to zero. */
    async resetRepeatCount(guildId: string): Promise<boolean> {
        try {
            return await this.setRepeatCount(guildId, 0)
        } catch (error) {
            errorLog({ message: 'Failed to reset repeat count', error })
            return false
        }
    }

    /** Clears all guild session state (settings, counters, repeat count). */
    async clearGuildSessions(guildId: string): Promise<boolean> {
        try {
            const [settingsDeleted, counterReset, repeatReset] =
                await Promise.all([
                    this.deleteGuildSettings(guildId),
                    this.resetAutoplayCounter(guildId),
                    this.resetRepeatCount(guildId),
                ])

            return settingsDeleted && counterReset && repeatReset
        } catch (error) {
            errorLog({ message: 'Failed to clear guild sessions', error })
            return false
        }
    }

    /**
     * Checks if a command is rate-limited for a guild and, if not, records the
     * current use. Cooldowns are ephemeral (in-memory), so they reset on restart.
     */
    async isRateLimited(
        guildId: string,
        command: string,
        cooldown: number,
    ): Promise<boolean> {
        const key = `${guildId}:${command}`
        const lastUsed = this.rateLimits.get(key)
        const now = Date.now()

        if (lastUsed !== undefined && now - lastUsed < cooldown * 1000) {
            return true
        }
        this.rateLimits.set(key, now)
        return false
    }

    /** Records the rate-limit timestamp for a command in a guild (in-memory). */
    async setRateLimit(
        guildId: string,
        command: string,
        _cooldown: number,
    ): Promise<void> {
        this.rateLimits.set(`${guildId}:${command}`, Date.now())
    }

    /** Clears all autoplay counters across all guilds. */
    async clearAllAutoplayCounters(): Promise<boolean> {
        try {
            const prisma = getPrismaClient()
            await prisma.guildCounter.updateMany({
                data: { autoplayCount: 0, autoplayLastReset: new Date() },
            })
            return true
        } catch (error) {
            errorLog({
                message: 'Failed to clear all autoplay counters',
                error,
            })
            return false
        }
    }
}

/** Singleton instance of GuildSettingsService. */
export const guildSettingsService = new GuildSettingsService()
