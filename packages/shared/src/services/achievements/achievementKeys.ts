/** Every profile achievement, in the order they are shown. */
export const ACHIEVEMENT_KEYS = [
    'streak_7',
    'discoverer',
    'dj_week_3',
    'collector',
] as const

export type AchievementKey = (typeof ACHIEVEMENT_KEYS)[number]
