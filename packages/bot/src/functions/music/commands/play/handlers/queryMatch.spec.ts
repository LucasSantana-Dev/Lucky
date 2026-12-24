import { sharesKeyWord } from './queryMatch'

describe('sharesKeyWord', () => {
    it.each([
        // Both ended in "not found" in production (23/12 and 20/12).
        ['جانجان', 'منوچهر سخایی . جان جان', 'fariborz2014'],
        ['gay kawaiisprite', 'GAY', 'Kawai Sprite'],
        ['black pink', 'How You Like That', 'BLACKPINK'],
        ['bohemian rapsody', 'Bohemian Rhapsody', 'Queen'],
        ['U2', 'One', 'Somebody'],
    ])('%s is about %s by %s', (query, title, author) => {
        expect(sharesKeyWord({ title, author }, query)).toBe(true)
    })

    it.each([
        ['جانجان', 'Jangan Tinggalkan', 'Dinia Sari'],
        [
            'o que separa os homens dos meninos part 2',
            'Dona do Hospício - Ao vivo',
            'Thalles e Júnior',
        ],
        ['a lot of love', 'Lot', 'Of A'],
        ['in the city', 'In the Air', 'Phil'],
    ])('%s is not about %s by %s', (query, title, author) => {
        expect(sharesKeyWord({ title, author }, query)).toBe(false)
    })
})
