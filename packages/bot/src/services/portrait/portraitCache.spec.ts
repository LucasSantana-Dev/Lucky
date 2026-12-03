import {
    recallPortrait,
    rememberPortrait,
    resetPortraitCache,
} from './portraitCache'

describe('portrait cache', () => {
    beforeEach(() => resetPortraitCache())

    it('keeps a card for 15 minutes per member and server', () => {
        const jpeg = Buffer.from('a')
        rememberPortrait('u1', 'g1', jpeg, 0)

        expect(recallPortrait('u1', 'g1', 15 * 60 * 1000 - 1)).toBe(jpeg)
        expect(recallPortrait('u1', 'g2', 0)).toBeNull()
        expect(recallPortrait('u2', 'g1', 0)).toBeNull()
        expect(recallPortrait('u1', 'g1', 15 * 60 * 1000)).toBeNull()
        // The expired entry is gone, not just hidden.
        expect(recallPortrait('u1', 'g1', 0)).toBeNull()
    })
})
