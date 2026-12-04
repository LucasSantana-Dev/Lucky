import {
    achievementText,
    getAchievements,
} from '@lucky/shared/services/achievements/index'
import type { PortraitLanguage } from '@lucky/shared/services/render/portraitText'
import { warnLog } from '@lucky/shared/utils'

/**
 * The member's earned badges as a few lines for a Discord message, or an
 * empty string when they have none (or the read failed). Only earned badges
 * are shown: no progress bars, nothing that reads like a to-do list. Free
 * for everyone; the vote never gates it.
 */
export async function achievementsBlock(
    userId: string,
    language: PortraitLanguage,
): Promise<string> {
    try {
        const earned = (await getAchievements(userId)).filter((a) => a.earned)
        if (earned.length === 0) return ''
        const text = achievementText(language)
        const lines = earned.map((a) => {
            const item = text.items[a.key]
            return `${item.emoji} **${item.name}**: ${item.description}`
        })
        return `\n\n**🏅 ${text.heading}**\n${lines.join('\n')}`
    } catch (error) {
        warnLog({
            message: 'achievements: block unavailable',
            data: {
                error: error instanceof Error ? error.message : String(error),
            },
        })
        return ''
    }
}
