import { artistRoomInWindow } from './artistShare'

const by = (author: string, n: number) =>
    Array.from({ length: n }, () => ({ author }))

describe('artistRoomInWindow', () => {
    test('an artist at 70% of the last ten gets no more picks', () => {
        const room = artistRoomInWindow(
            [...by('Kanye West', 7), ...by('JAY-Z', 3)],
            2,
        )
        // Two picks push the two oldest (JAY-Z) out: 7 Kanye, 1 JAY-Z stay.
        expect(room.get('kanye west')).toBe(0)
        expect(room.get('jay-z')).toBe(6)
    })

    test('a whole discography in the window leaves no room for that artist', () => {
        const room = artistRoomInWindow(by('Kanye West', 12), 3)
        expect(room.get('kanye west')).toBe(0)
    })

    test('counts the incoming picks on a fresh session', () => {
        // One requested song plus three picks: 70% of 4 is 2, one is used.
        const room = artistRoomInWindow(by('Kanye West', 1), 3)
        expect(room.get('kanye west')).toBe(1)
    })

    test('shares the limit across featured credits of the same artist', () => {
        const room = artistRoomInWindow(
            [
                ...by('Kanye West feat. JAY-Z', 3),
                ...by('Kanye West', 4),
                ...by('Kid Cudi', 3),
            ],
            1,
        )
        expect(room.get('kanye west')).toBe(0)
    })

    test('leaves artists outside the window unlisted', () => {
        const room = artistRoomInWindow(
            [...by('A', 5), ...by('B', 5), ...by('C', 3)],
            1,
        )
        expect(room.has('c')).toBe(false)
        expect(room.get('a')).toBe(2)
        expect(room.get('b')).toBe(3)
    })

    test('ignores tracks with no author', () => {
        expect(artistRoomInWindow([{ author: null }, {}], 1).size).toBe(0)
    })
})
