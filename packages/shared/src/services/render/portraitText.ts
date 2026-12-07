/**
 * Text drawn on the portrait card, in the three languages the bot and the
 * panel speak. Kept here (not in the bot locales) so the Discord command and
 * the panel page draw the same words.
 */
export type PortraitLanguage = 'pt-BR' | 'en' | 'es'

type PortraitText = {
    heading: string
    /** The yearly retrospective's personal card ("Minha retrospectiva"). */
    yearHeading: string
    hoursLabel: string
    playsLabel: string
    finishedLabel: string
    topLabel: string
    timesLabel: string
    artistsLabel: string
    persona: Record<
        'loyal' | 'picky' | 'explorer',
        { title: string; line: string }
    >
}

const TEXT: Record<PortraitLanguage, PortraitText> = {
    'pt-BR': {
        heading: 'RETRATO MUSICAL · {{name}}',
        yearHeading: 'MEU {{year}} · {{name}}',
        hoursLabel: 'DE MÚSICA QUE VOCÊ PEDIU',
        playsLabel: 'MÚSICAS PEDIDAS',
        finishedLabel: 'OUVIDAS ATÉ O FIM',
        topLabel: 'A SUA MAIS PEDIDA',
        timesLabel: 'vezes',
        artistsLabel: 'SEUS ARTISTAS',
        persona: {
            loyal: {
                title: 'Fã de carteirinha',
                line: '{{artist}} foi {{percent}}% de tudo que você pediu.',
            },
            picky: {
                title: 'Ouvido exigente',
                line: 'Uma em cada {{every}} músicas foi pulada até achar a certa.',
            },
            explorer: {
                title: 'Explorador',
                line: 'Nenhum artista passou de um quarto dos seus pedidos.',
            },
        },
    },
    en: {
        heading: 'MUSIC PORTRAIT · {{name}}',
        yearHeading: 'MY {{year}} · {{name}}',
        hoursLabel: 'OF MUSIC YOU REQUESTED',
        playsLabel: 'SONGS REQUESTED',
        finishedLabel: 'PLAYED TO THE END',
        topLabel: 'YOUR MOST REQUESTED',
        timesLabel: 'times',
        artistsLabel: 'YOUR ARTISTS',
        persona: {
            loyal: {
                title: 'Die-hard fan',
                line: '{{artist}} was {{percent}}% of everything you requested.',
            },
            picky: {
                title: 'Picky ear',
                line: 'One in every {{every}} songs was skipped to find the right one.',
            },
            explorer: {
                title: 'Explorer',
                line: 'No artist reached a quarter of your requests.',
            },
        },
    },
    es: {
        heading: 'RETRATO MUSICAL · {{name}}',
        yearHeading: 'MI {{year}} · {{name}}',
        hoursLabel: 'DE MÚSICA QUE PEDISTE',
        playsLabel: 'CANCIONES PEDIDAS',
        finishedLabel: 'ESCUCHADAS HASTA EL FINAL',
        topLabel: 'TU MÁS PEDIDA',
        timesLabel: 'veces',
        artistsLabel: 'TUS ARTISTAS',
        persona: {
            loyal: {
                title: 'Fan incondicional',
                line: '{{artist}} fue el {{percent}}% de todo lo que pediste.',
            },
            picky: {
                title: 'Oído exigente',
                line: 'Te saltaste una de cada {{every}} canciones hasta dar con la correcta.',
            },
            explorer: {
                title: 'Explorador',
                line: 'Ningún artista llegó a un cuarto de tus pedidos.',
            },
        },
    },
}

/** pt-BR for Portuguese, es for Spanish, English for anything else. */
export function portraitLanguage(
    raw: string | null | undefined,
): PortraitLanguage {
    const lang = (raw ?? '').toLowerCase()
    if (lang.startsWith('pt')) return 'pt-BR'
    if (lang.startsWith('es')) return 'es'
    return 'en'
}

export function portraitText(language: PortraitLanguage): PortraitText {
    return TEXT[language]
}

/** Fills `{{name}}` slots; a missing value leaves the slot empty. */
export function fillSlots(
    template: string,
    vars: Record<string, string | number> = {},
): string {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) =>
        key in vars ? String(vars[key]) : '',
    )
}
