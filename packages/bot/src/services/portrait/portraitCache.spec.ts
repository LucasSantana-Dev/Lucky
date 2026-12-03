import {
    recallPortrait,
    rememberPortrait,
    resetPortraitCache,
} from './portraitCache'

describe('portrait cache', () => {
    beforeEach(() => resetPortraitCache())

    it('keeps a card for 15 minutes per member', () => {
        const jpeg = Buffer.from('a')
        rememberPortrait('u1', jpeg, 0)

        expect(recallPortrait('u1', 15 * 60 * 1000 - 1)).toBe(jpeg)
        expect(recallPortrait('u1', 15 * 60 * 1000)).toBeNull()
        expect(recallPortrait('u2', 0)).toBeNull()
    })
})
