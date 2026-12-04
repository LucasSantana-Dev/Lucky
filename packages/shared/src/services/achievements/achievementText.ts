import type { PortraitLanguage } from '../render/portraitText'
import type { AchievementKey } from './achievementKeys'

/**
 * Names and lines of the profile achievements, in the three languages the
 * bot and the panel speak. Kept in shared so `/portrait` and the panel page
 * show the same words.
 */
type AchievementText = {
    heading: string
    items: Record<
        AchievementKey,
        { emoji: string; name: string; description: string }
    >
}

const TEXT: Record<PortraitLanguage, AchievementText> = {
    'pt-BR': {
        heading: 'Conquistas',
        items: {
            streak_7: {
                emoji: '🔥',
                name: 'Sete dias seguidos',
                description: 'Pediu música 7 dias seguidos.',
            },
            discoverer: {
                emoji: '🧭',
                name: 'Descobridor',
                description:
                    'Pediu um artista antes de todo mundo no servidor, e depois mais 2 pessoas pediram também.',
            },
            dj_week_3: {
                emoji: '🎧',
                name: 'DJ da casa',
                description: 'Foi o DJ da semana de um servidor 3 vezes.',
            },
            collector: {
                emoji: '💛',
                name: 'Colecionador',
                description: 'Curtiu 25 músicas com /like.',
            },
        },
    },
    en: {
        heading: 'Achievements',
        items: {
            streak_7: {
                emoji: '🔥',
                name: 'Seven days straight',
                description: 'Requested music 7 days in a row.',
            },
            discoverer: {
                emoji: '🧭',
                name: 'Discoverer',
                description:
                    'Requested an artist before anyone else in the server, and then 2 more people requested it too.',
            },
            dj_week_3: {
                emoji: '🎧',
                name: 'House DJ',
                description: 'Was a server’s DJ of the week 3 times.',
            },
            collector: {
                emoji: '💛',
                name: 'Collector',
                description: 'Liked 25 songs with /like.',
            },
        },
    },
    es: {
        heading: 'Logros',
        items: {
            streak_7: {
                emoji: '🔥',
                name: 'Siete días seguidos',
                description: 'Pidió música 7 días seguidos.',
            },
            discoverer: {
                emoji: '🧭',
                name: 'Descubridor',
                description:
                    'Pidió un artista antes que nadie en el servidor, y luego 2 personas más también lo pidieron.',
            },
            dj_week_3: {
                emoji: '🎧',
                name: 'DJ de la casa',
                description: 'Fue el DJ de la semana de un servidor 3 veces.',
            },
            collector: {
                emoji: '💛',
                name: 'Coleccionista',
                description: 'Le dio me gusta a 25 canciones con /like.',
            },
        },
    },
}

export function achievementText(language: PortraitLanguage): AchievementText {
    return TEXT[language]
}
