const searchMock = jest.fn()

jest.mock('@lucky/shared/utils/deezer/deezerCatalog', () => ({
    searchDeezerCatalogTracks: (...args: unknown[]) => searchMock(...args),
}))

jest.mock('@lucky/shared/utils/general/log', () => ({
    debugLog: jest.fn(),
}))

import {
    deezerSearchText,
    dressWithDeezer,
    clearDeezerMatchCacheForTests,
    findDeezerMatch,
    findDeezerMatchInBackground,
    matchesQuery,
    type DeezerMatch,
} from './deezerCatalogMatch'

function hit(title: string, artist: string): DeezerMatch {
    return {
        title,
        artist,
        album: 'Album',
        durationMs: 180_000,
        imageUrl: 'https://cdn/250.jpg',
        coverUrl: 'https://cdn/500.jpg',
    }
}

function track(title: string, author = 'Some Channel') {
    const t: any = {
        title,
        author,
        thumbnail: 'https://yt/thumb.jpg',
        metadata: { requestedQuery: 'q' },
    }
    t.setMetadata = jest.fn((m: unknown) => {
        t.metadata = m
    })
    return t
}

describe('matchesQuery', () => {
    it('takes a hit typed by title alone or with its artist', () => {
        const vampira = hit('Vampira', 'Matuê')
        expect(matchesQuery(vampira, 'vampira')).toBe(true)
        expect(matchesQuery(vampira, 'vampira matue')).toBe(true)
        expect(matchesQuery(vampira, 'matue vampira')).toBe(true)
    })

    it('forgives a typing error in a long word', () => {
        expect(matchesQuery(hit('Esquinas', 'Djavan'), 'esquians djavan')).toBe(
            true,
        )
    })

    it('refuses a query with words that are not the title or the artist', () => {
        expect(
            matchesQuery(
                hit('Música Triste', 'Someone'),
                'musica triste pra chorar',
            ),
        ).toBe(false)
    })

    it('refuses a hit whose title is not in the query', () => {
        expect(matchesQuery(hit('Other Song', 'Matuê'), 'matue')).toBe(false)
    })

    it('counts each featured artist as the artist', () => {
        expect(
            matchesQuery(hit('Kenny G', 'Matuê feat. Teto'), 'kenny g teto'),
        ).toBe(true)
    })

    it('refuses an empty query', () => {
        expect(matchesQuery(hit('Vampira', 'Matuê'), '  ')).toBe(false)
    })
})

describe('findDeezerMatch', () => {
    beforeEach(() => {
        searchMock.mockReset()
        clearDeezerMatchCacheForTests()
    })

    it('returns the first hit that is what was typed', async () => {
        searchMock.mockResolvedValue([
            hit('Vampira (Remix)', 'DJ X'),
            hit('Vampira', 'Matuê'),
        ])
        const match = await findDeezerMatch('vampira matue')
        expect(match?.artist).toBe('Matuê')
        expect(searchMock).toHaveBeenCalledWith(
            'vampira matue',
            5,
            expect.any(AbortSignal),
        )
    })

    it('is null for links and empty text without asking Deezer', async () => {
        expect(await findDeezerMatch('https://youtu.be/abc')).toBeNull()
        expect(await findDeezerMatch('   ')).toBeNull()
        expect(searchMock).not.toHaveBeenCalled()
    })

    it('is null when Deezer fails or has no match', async () => {
        searchMock.mockRejectedValueOnce(new Error('down'))
        expect(await findDeezerMatch('vampira')).toBeNull()
        searchMock.mockResolvedValueOnce([hit('Other', 'Someone')])
        expect(await findDeezerMatch('vampira')).toBeNull()
    })

    it('answers a repeated query from the cache, "no match" included', async () => {
        searchMock.mockResolvedValue([hit('Vampira', 'Matuê')])
        await findDeezerMatch('Vampira Matue')
        const again = await findDeezerMatch('vampira matue ')
        expect(again?.artist).toBe('Matuê')
        searchMock.mockResolvedValue([hit('Other', 'Someone')])
        expect(await findDeezerMatch('nothing here')).toBeNull()
        expect(await findDeezerMatch('nothing here')).toBeNull()
        expect(searchMock).toHaveBeenCalledTimes(2)
    })

    it('shares one request between callers waiting for the same text', async () => {
        searchMock.mockResolvedValue([hit('Vampira', 'Matuê')])
        const [first, second] = await Promise.all([
            findDeezerMatch('vampira matue'),
            findDeezerMatch(' Vampira Matue'),
        ])
        expect(first?.artist).toBe('Matuê')
        expect(second).toBe(first)
        expect(searchMock).toHaveBeenCalledTimes(1)
    })

    it('asks again after a failed call instead of caching it', async () => {
        searchMock.mockRejectedValueOnce(new Error('down'))
        expect(await findDeezerMatch('vampira matue')).toBeNull()
        searchMock.mockResolvedValueOnce([hit('Vampira', 'Matuê')])
        expect((await findDeezerMatch('vampira matue'))?.artist).toBe('Matuê')
    })

    it('asks again after an empty answer (how Deezer errors and quota pauses look)', async () => {
        searchMock.mockResolvedValueOnce([])
        expect(await findDeezerMatch('vampira matue')).toBeNull()
        searchMock.mockResolvedValueOnce([hit('Vampira', 'Matuê')])
        expect((await findDeezerMatch('vampira matue'))?.artist).toBe('Matuê')
    })
})

describe('deezerSearchText', () => {
    it('is the artist then the title', () => {
        expect(deezerSearchText(hit('Vampira', 'Matuê'))).toBe('Matuê Vampira')
    })
})

describe('dressWithDeezer', () => {
    it('shows the found upload under Deezer name and cover', () => {
        const t = track('Matuê - Vampira (Clipe Oficial)', 'Matuê')
        expect(dressWithDeezer(t, hit('Vampira', 'Matuê'))).toBe(true)
        expect(t.title).toBe('Vampira')
        expect(t.author).toBe('Matuê')
        expect(t.thumbnail).toBe('https://cdn/500.jpg')
        expect(t.metadata).toEqual({ requestedQuery: 'q', catalog: 'deezer' })
    })

    it('falls back to the small cover when there is no big one', () => {
        const t = track('Vampira', 'Matuê')
        dressWithDeezer(t, { ...hit('Vampira', 'Matuê'), coverUrl: null })
        expect(t.thumbnail).toBe('https://cdn/250.jpg')
    })

    it('leaves a different song alone', () => {
        const t = track('Kenny G', 'Matuê')
        expect(dressWithDeezer(t, hit('Vampira', 'Matuê'))).toBe(false)
        expect(t.title).toBe('Kenny G')
        expect(t.setMetadata).not.toHaveBeenCalled()
    })

    it('leaves a remix alone when Deezer named the original', () => {
        const t = track('Vampira (Slowed + Reverb)')
        expect(dressWithDeezer(t, hit('Vampira', 'Matuê'))).toBe(false)
        expect(t.title).toBe('Vampira (Slowed + Reverb)')
    })

    it('leaves another artist song with the same title alone', () => {
        const t = track('Vampira (Official Audio)', 'Banda Qualquer')
        expect(dressWithDeezer(t, hit('Vampira', 'Matuê'))).toBe(false)
        expect(t.author).toBe('Banda Qualquer')
    })

    it('takes the artist credited in the title of a channel upload', () => {
        const t = track('Matuê - Vampira', 'Lyrics Hub')
        expect(dressWithDeezer(t, hit('Vampira', 'Matuê'))).toBe(true)
    })

    it('leaves an upload with a featured artist Deezer lacks alone', () => {
        const t = track(
            'Sade - Young Lion featuring Schwanbeck & Slim Thug',
            'realphareed',
        )
        expect(dressWithDeezer(t, hit('Young Lion', 'Sade'))).toBe(false)
    })

    it('takes a featured artist Deezer credits too', () => {
        const t = track(
            'Luis Fonsi - Despacito ft. Daddy Yankee (Official Video)',
            'LuisFonsiVEVO',
        )
        expect(
            dressWithDeezer(
                t,
                hit('Despacito (feat. Daddy Yankee)', 'Luis Fonsi'),
            ),
        ).toBe(true)
    })

    it('does nothing without a track', () => {
        expect(dressWithDeezer(undefined, hit('Vampira', 'Matuê'))).toBe(false)
    })
})

describe('remastered songs', () => {
    const genesis = hit('Jesus He Knows Me (2007 Remaster)', 'Genesis')

    it('are found by the song name alone', () => {
        expect(matchesQuery(genesis, 'genesis jesus he knows me')).toBe(true)
    })

    // The official video was thrown away in production (19/12).
    it.each([
        'Genesis - Jesus He Knows Me (Official Music Video)',
        'Jesus He Knows Me (2007 Remaster)',
        'Jesus He Knows Me (Remastered 2007)',
        'Jesus He Knows Me - Remastered 2007',
    ])('take the upload "%s"', (title) => {
        expect(dressWithDeezer(track(title, 'Genesis'), genesis)).toBe(true)
    })

    it.each([
        'Jesus He Knows Me (Live)',
        'Jesus He Knows Me (Remastered Live 2007)',
    ])('do not take the live take "%s"', (title) => {
        expect(dressWithDeezer(track(title, 'Genesis'), genesis)).toBe(false)
        const remastered = hit('Jesus He Knows Me (Remastered 2007)', 'Genesis')
        expect(dressWithDeezer(track(title, 'Genesis'), remastered)).toBe(false)
    })
})

describe('findDeezerMatchInBackground', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        searchMock.mockReset()
        searchMock.mockResolvedValue([hit('Other', 'Someone')])
        clearDeezerMatchCacheForTests()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    const askMany = (count: number, prefix = 'song') =>
        Array.from({ length: count }, (_, i) =>
            findDeezerMatchInBackground(`${prefix} ${i}`),
        )

    it('stops at its share of the quota and gives up on the rest', async () => {
        const all = askMany(60)
        await jest.advanceTimersByTimeAsync(0)
        expect(searchMock).toHaveBeenCalledTimes(35)

        await expect(Promise.all(all)).resolves.toHaveLength(60)
        expect(searchMock).toHaveBeenCalledTimes(35)
    })

    it('never holds back someone using /play', async () => {
        void askMany(60)
        await jest.advanceTimersByTimeAsync(0)
        await findDeezerMatch('vampira')
        expect(searchMock).toHaveBeenCalledTimes(36)
    })

    it('counts the calls /play makes', async () => {
        for (let i = 0; i < 30; i++) await findDeezerMatch(`typed ${i}`)
        void askMany(10)
        await jest.advanceTimersByTimeAsync(0)
        expect(searchMock).toHaveBeenCalledTimes(35)
    })

    it('waits when a call is free within 2 s', async () => {
        void askMany(35)
        await jest.advanceTimersByTimeAsync(3_500)
        void findDeezerMatchInBackground('late song')
        await jest.advanceTimersByTimeAsync(1_499)
        expect(searchMock).toHaveBeenCalledTimes(35)
        await jest.advanceTimersByTimeAsync(1)
        expect(searchMock).toHaveBeenCalledTimes(36)
    })

    it('uses an answer that came in during the wait', async () => {
        void askMany(35)
        await jest.advanceTimersByTimeAsync(3_500)
        const waiting = findDeezerMatchInBackground('vampira')
        searchMock.mockResolvedValue([hit('Vampira', 'Matuê')])
        await findDeezerMatch('vampira')
        await jest.advanceTimersByTimeAsync(2_000)
        await expect(waiting).resolves.toMatchObject({ title: 'Vampira' })
        expect(searchMock).toHaveBeenCalledTimes(36)
    })

    it('is free again once the window has passed', async () => {
        void askMany(35)
        await jest.advanceTimersByTimeAsync(5_000)
        void askMany(35, 'next')
        await jest.advanceTimersByTimeAsync(0)
        expect(searchMock).toHaveBeenCalledTimes(70)
    })
})
