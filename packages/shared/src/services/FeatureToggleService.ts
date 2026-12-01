import type {
    FeatureToggleName,
    GlobalFeatureToggleProvider,
    GlobalFeatureToggleState,
} from '../types/featureToggle'
import { getFeatureToggleConfig } from '../config/featureToggles'
import { getPrismaClient } from '../utils/database/prismaClient'
import { warnLog } from '../utils/general/log'

/** Manages feature toggles with multi-layer provider support (database, environment). */
class FeatureToggleService {
    private fallbackToggles: Map<FeatureToggleName, boolean> = new Map()

    constructor() {
        this.loadFallbackToggles()
    }

    private loadFallbackToggles(): void {
        const config = getFeatureToggleConfig()
        for (const [name, toggleConfig] of Object.entries(config)) {
            this.fallbackToggles.set(
                name as FeatureToggleName,
                toggleConfig.enabled,
            )
        }
    }

    private getFallbackValue(name: FeatureToggleName): boolean {
        return this.fallbackToggles.get(name) ?? true
    }

    private get db() {
        return getPrismaClient()
    }

    private async readDbGlobalOverride(name: string): Promise<boolean | null> {
        const row = await this.db.globalFeatureToggle.findUnique({
            where: { name },
            select: { enabled: true },
        })
        return row?.enabled ?? null
    }

    private async getDbGlobalOverride(name: string): Promise<boolean | null> {
        try {
            return await this.readDbGlobalOverride(name)
        } catch (error) {
            // Fail open to the environment/config fallback, but surface the
            // failure: a swallowed-to-null DB error here was indistinguishable
            // from "no override set", hiding a persistent outage (#1286 B3).
            warnLog({
                message:
                    'Failed to read global feature toggle override; falling back to config default',
                error,
                data: { name },
            })
            return null
        }
    }

    private async getDbGuildOverride(
        guildId: string,
        name: string,
    ): Promise<boolean | null> {
        try {
            const row = await this.db.guildFeatureToggle.findUnique({
                where: { guildId_name: { guildId, name } },
                select: { enabled: true },
            })
            return row?.enabled ?? null
        } catch (error) {
            warnLog({
                message:
                    'Failed to read guild feature toggle override; falling back to global value',
                error,
                data: { guildId, name },
            })
            return null
        }
    }

    /** Sets a guild-scoped feature toggle override in the database. */
    async setGuildFeatureToggle(
        guildId: string,
        name: FeatureToggleName,
        enabled: boolean,
    ): Promise<void> {
        await this.db.guildFeatureToggle.upsert({
            where: { guildId_name: { guildId, name } },
            update: { enabled },
            create: { guildId, name, enabled },
        })
    }

    /** Sets a global feature toggle override in the database. */
    async setGlobalFeatureToggle(
        name: FeatureToggleName,
        enabled: boolean,
    ): Promise<void> {
        await this.db.globalFeatureToggle.upsert({
            where: { name },
            update: { enabled },
            create: { name, enabled },
        })
    }

    /** Gets the current toggle provider (database). */
    getGlobalToggleProvider(): GlobalFeatureToggleProvider {
        return 'database'
    }

    /** Gets the global toggle status with provider information. */
    async getGlobalToggleStatus(
        name: FeatureToggleName,
    ): Promise<GlobalFeatureToggleState> {
        const fallbackValue = this.getFallbackValue(name)

        const dbOverride = await this.getDbGlobalOverride(name)
        if (dbOverride !== null) {
            return {
                enabled: dbOverride,
                provider: 'database',
                writable: true,
            }
        }

        return {
            enabled: fallbackValue,
            provider: 'environment',
            writable: true,
        }
    }

    /**
     * Like `isEnabledGlobal`, but a failed database read throws instead of
     * falling back to the config default. For flags that must fail closed
     * (SPOTIFY_INTEGRATION): the caller decides what an unreadable flag means.
     */
    async isEnabledGlobalStrict(name: FeatureToggleName): Promise<boolean> {
        const dbOverride = await this.readDbGlobalOverride(name)
        return dbOverride ?? this.getFallbackValue(name)
    }

    /**
     * Global state of several flags with one database read. Throws when the
     * read fails (no silent fallback), like `isEnabledGlobalStrict`.
     */
    async getGlobalStatesStrict(
        names: readonly FeatureToggleName[],
    ): Promise<Record<string, boolean>> {
        const rows = await this.db.globalFeatureToggle.findMany({
            where: { name: { in: [...names] } },
            select: { name: true, enabled: true },
        })
        const overrides = new Map(rows.map((row) => [row.name, row.enabled]))
        const states: Record<string, boolean> = {}
        for (const name of names) {
            states[name] = overrides.get(name) ?? this.getFallbackValue(name)
        }
        return states
    }

    /** Checks if a feature is globally enabled. */
    async isEnabledGlobal(name: FeatureToggleName): Promise<boolean> {
        const status = await this.getGlobalToggleStatus(name)
        return status.enabled
    }

    /**
     * Checks if a feature is enabled, optionally scoped to a guild. A guild
     * override wins over the global value, except that an explicit global
     * `false` in the database acts as a kill switch for every guild.
     */
    async isEnabled(
        name: FeatureToggleName,
        context?: { userId?: string; guildId?: string },
    ): Promise<boolean> {
        const guildOverride = context?.guildId
            ? await this.getDbGuildOverride(context.guildId, name)
            : null
        if (guildOverride === null) return this.isEnabledGlobal(name)
        if (!guildOverride) return false
        try {
            return (await this.readDbGlobalOverride(name)) !== false
        } catch (error) {
            // An unreadable kill switch must not leave an opted-in guild on.
            warnLog({
                message:
                    'Failed to read global kill switch for guild opt-in; treating feature as disabled',
                error,
                data: { guildId: context?.guildId, name },
            })
            return false
        }
    }

    /** Returns a copy of all loaded fallback toggles. */
    getAllToggles(): Map<FeatureToggleName, boolean> {
        return new Map(this.fallbackToggles)
    }

    /** Gets a toggle value from the fallback configuration. */
    getToggle(name: FeatureToggleName): boolean {
        return this.getFallbackValue(name)
    }
}

/** Singleton instance of FeatureToggleService. */
export const featureToggleService = new FeatureToggleService()
