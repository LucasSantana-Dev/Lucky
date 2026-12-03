import type { TFunction } from 'i18next'
import { guildSettingsService } from '@lucky/shared/services'
import { translatorFor } from './index'
import type { BotLanguage } from '@lucky/shared/constants'
import { resolveGuildLanguage } from './resolveGuildLanguage'

/**
 * The bridge between an incoming Discord interaction and a language-bound
 * translator. This is the ONLY thing a command should need to call.
 *
 * `guildId` may be null: music commands guard the no-Guild case explicitly, and
 * `resolveGuildLanguage` returns the default for it without touching the
 * database.
 *
 * The settings read is wrapped in the resolver's cache, so a Guild costs one
 * query per TTL rather than one per reply.
 */
type LanguageInteraction = {
    guildId: string | null
    guild?: { preferredLocale?: string | null } | null
}

/** The guild's language: settings first, then the guild's Discord locale. */
export async function languageForInteraction(
    interaction: LanguageInteraction,
): Promise<BotLanguage> {
    return resolveGuildLanguage(interaction.guildId, async () => ({
        settingsLanguage: interaction.guildId
            ? (await guildSettingsService.getGuildSettings(interaction.guildId))
                  ?.language
            : undefined,
        preferredLocale: interaction.guild?.preferredLocale ?? undefined,
    }))
}

export async function translatorForInteraction(
    interaction: LanguageInteraction,
): Promise<TFunction> {
    return translatorFor(await languageForInteraction(interaction))
}
