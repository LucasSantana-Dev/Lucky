import type { Page } from '@playwright/test'

/** Flat round "photo" so the shelves look like they do with real pictures. */
function photo(name: string): string {
    let hue = 0
    for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${hue} 45% 42%)'/><stop offset='1' stop-color='hsl(${(hue + 50) % 360} 40% 18%)'/></linearGradient></defs><rect width='100' height='100' fill='url(#g)'/><circle cx='50' cy='40' r='17' fill='hsl(${hue} 30% 80% / .55)'/><ellipse cx='50' cy='92' rx='32' ry='26' fill='hsl(${hue} 30% 80% / .45)'/></svg>`
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

function artist(name: string) {
    return {
        id: `id-${name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
        name,
        imageUrl: photo(name),
        popularity: 50,
        genres: [],
    }
}

function pref(name: string, preference: 'prefer' | 'block', daysAgo = 1) {
    const at = new Date(Date.now() - daysAgo * 86_400_000).toISOString()
    const key = name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    return {
        id: `pref-${key}`,
        discordUserId: 'u1',
        guildId: '111111111111111111',
        artistKey: key,
        artistName: name,
        spotifyId: null,
        imageUrl: photo(name),
        preference,
        createdAt: at,
        updatedAt: at,
    }
}

const LIKED = [
    pref('Radiohead', 'prefer', 1),
    pref('Kendrick Lamar', 'prefer', 2),
    pref('Los Hermanos', 'prefer', 3),
    pref('Jorge & Mateus', 'prefer', 4),
    pref('Billie Eilish', 'prefer', 5),
    pref('MF DOOM', 'prefer', 6),
    pref('Radwimps', 'prefer', 7),
    pref('Pink Floyd', 'prefer', 8),
]
const BLOCKED = [
    pref('Forrozão Tropykalia', 'block'),
    pref('Slipknot', 'block'),
]

const RELATED: Record<string, string[]> = {
    Radiohead: [
        'Thom Yorke',
        'Portishead',
        'Massive Attack',
        'The Smile',
        'Muse',
        'Arcade Fire',
        'Bon Iver',
        'Sigur Rós',
    ],
    'Kendrick Lamar': [
        'J. Cole',
        'SZA',
        'Travis Scott',
        'Tyler, The Creator',
        'Baby Keem',
        'Frank Ocean',
        'Childish Gambino',
        'A$AP Rocky',
    ],
    'Los Hermanos': [
        'Marcelo Camelo',
        'Little Joy',
        'Terno Rei',
        'Boogarins',
        'O Terno',
        'Los Porongas',
        'Vanguart',
        'Tim Bernardes',
    ],
}

const PLAYED = [
    ['Kanye West', 162],
    ['BTS', 56],
    ['Gustavo Santaolalla', 44],
    ['Radiohead', 42],
    ['Jorge & Mateus', 38],
    ['Sidoka', 38],
    ['Evan Call', 34],
    ['Kendrick Lamar', 30],
    ['2Pac', 29],
] as const

const SUGGESTIONS = [
    'Mitski',
    'Phoebe Bridgers',
    'Lupe de Lupe',
    'Zimbra',
    'Fleetwood Mac',
    'Jeff Buckley',
    'NX Zero',
    'Tame Impala',
    'Mac DeMarco',
]

const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
})

export async function mockTaste(page: Page, saves: unknown[]) {
    const preferences = [...LIKED, ...BLOCKED]
    await page.route('**/api/users/me/preferred-artists**', (route) =>
        route.request().method() === 'DELETE'
            ? route.fulfill(json({ success: true }))
            : route.fulfill(json({ preferences })),
    )
    await page.route('**/api/artists/preferences/batch', (route) => {
        const body = route.request().postDataJSON() as {
            items: Array<{
                artistKey: string
                artistName: string
                preference: 'prefer' | 'block'
            }>
        }
        saves.push(body)
        return route.fulfill(
            json({
                preferences: body.items.map((i) =>
                    pref(i.artistName, i.preference, 0),
                ),
            }),
        )
    })
    await page.route('**/api/artists/suggestions**', (route) =>
        route.fulfill(json({ artists: SUGGESTIONS.map(artist) })),
    )
    await page.route('**/api/artists/search**', (route) =>
        route.fulfill(
            json({ artists: ['Radiohead', 'Thom Yorke'].map(artist) }),
        ),
    )
    await page.route('**/api/artists/*/related**', (route) => {
        const name = new URL(route.request().url()).searchParams.get('name')
        const list = (name && RELATED[name]) || SUGGESTIONS.slice(0, 6)
        return route.fulfill(json({ artists: list.map(artist) }))
    })
    await page.route('**/api/artists/photos**', (route) => {
        const names = new URL(route.request().url()).searchParams.getAll('name')
        return route.fulfill(
            json({
                photos: names.map((name) => ({ name, imageUrl: photo(name) })),
            }),
        )
    })
    await page.route('**/api/guilds/*/music/history/top-artists**', (route) =>
        route.fulfill(
            json({
                artists: PLAYED.map(([name, plays]) => ({
                    artist: name,
                    plays,
                })),
            }),
        ),
    )
}
