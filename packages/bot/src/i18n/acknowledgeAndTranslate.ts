import type { ChatInputCommandInteraction } from 'discord.js'
import type { TFunction } from 'i18next'
import { debugLog } from '@lucky/shared/utils'
import { translatorForInteraction } from './translatorForInteraction'

/** Longest a lookup may take before Discord is told to wait. */
export const TRANSLATOR_BUDGET_MS = 1_000

/**
 * Tells Discord to wait, never throwing. For a command whose work can outlast
 * the 3 s window: start the work, and await this before replying.
 */
export async function deferSafely(
    interaction: ChatInputCommandInteraction,
): Promise<void> {
    if (interaction.deferred || interaction.replied) return
    try {
        await interaction.deferReply()
    } catch (error) {
        debugLog({
            message: `Defer failed in guild ${interaction.guildId}, continuing`,
            error,
        })
    }
}

/**
 * The translator for a reply that is about to go out. The language is almost
 * always cached, so the reply can be the first answer: deferring every time
 * cost one more round trip to Discord (~0.5 s) and flashed "thinking...". On
 * a cold cache the lookup reads the guild settings from the database; when
 * that takes longer than the budget the interaction is deferred, so
 * Discord's 3 s window cannot expire. A failed defer is not fatal:
 * interactionReply swallows later reply failures, so the command still runs.
 */
export async function acknowledgeAndTranslate(
    interaction: ChatInputCommandInteraction,
): Promise<TFunction> {
    const translator = translatorForInteraction(interaction)
    if (interaction.deferred || interaction.replied) return translator

    let timer: ReturnType<typeof setTimeout> | undefined
    const slow = new Promise<'slow'>((resolve) => {
        timer = setTimeout(() => resolve('slow'), TRANSLATOR_BUDGET_MS)
    })
    try {
        const first = await Promise.race([translator, slow])
        if (first !== 'slow') return first
    } finally {
        clearTimeout(timer)
    }
    await deferSafely(interaction)
    return translator
}
