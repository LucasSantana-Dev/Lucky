import { recapIdentity } from './recapIdentity'

describe('recapIdentity', () => {
    it('gives the uploads of one song the same key and a clean label', () => {
        const video = recapIdentity.track('Song (Official Video)', 'ArtistVEVO')
        const topic = recapIdentity.track('Song', 'Artist - Topic')

        expect(video.key).toBe(topic.key)
        expect(video).toMatchObject({ title: 'Song', author: 'Artist' })
    })

    it('keeps different songs apart', () => {
        expect(recapIdentity.track('Song A', 'Artist').key).not.toBe(
            recapIdentity.track('Song B', 'Artist').key,
        )
    })

    it('does not merge two titles that normalize to nothing', () => {
        const a = recapIdentity.track('🔥', 'X')
        const b = recapIdentity.track('💧', 'X')

        expect(a.key).not.toBe(b.key)
        expect(a).toMatchObject({ title: '🔥', author: 'X' })
    })

    it('does not merge one title by two authors that normalize to nothing', () => {
        const a = recapIdentity.track('Song', '🔥')
        const b = recapIdentity.track('Song', '💧')

        expect(a.key).not.toBe(b.key)
    })

    it('credits a featured track to the first artist', () => {
        const solo = recapIdentity.artist('Artist - Topic')
        const duo = recapIdentity.artist('Artist, Guest')
        const feat = recapIdentity.artist('artist feat. Guest')

        expect(duo.key).toBe(solo.key)
        expect(feat.key).toBe(solo.key)
        expect(solo.name).toBe('Artist')
    })

    it('falls back to the raw author when nothing is left', () => {
        expect(recapIdentity.artist('   ')).toEqual({
            key: 'raw:   ',
            name: '   ',
        })
    })
})
