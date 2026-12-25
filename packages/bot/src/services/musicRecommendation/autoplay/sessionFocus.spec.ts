import { parseSessionFocus } from './sessionFocus'

describe('parseSessionFocus', () => {
    it.each([
        { kind: 'dj' as const },
        { kind: 'artist' as const, name: 'Queen' },
        { kind: 'genre' as const, name: 'rock' },
    ])('reads $kind back from stored JSON', (focus) => {
        expect(parseSessionFocus(JSON.parse(JSON.stringify(focus)))).toEqual(
            focus,
        )
    })

    it.each([
        [undefined],
        [null],
        ['dj'],
        [{ kind: 'artist' }],
        [{ kind: 'genre', name: '' }],
        [{ kind: 'mood', name: 'sad' }],
    ])('ignores %j', (value) => {
        expect(parseSessionFocus(value)).toBeNull()
    })
})
