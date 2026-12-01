import { isLiveVersion } from './liveVersion'

describe('isLiveVersion', () => {
    test.each([
        'Stronger (Live at Glastonbury 2015)',
        'Stronger [Live]',
        'Evidências - Ao Vivo',
        'Evidências (Ao Vivo Em São Paulo)',
        'Labios Compartidos En Vivo',
        'Heart-Shaped Box - Live',
        'Heart-Shaped Box - Live at Reading',
        'About a Girl (MTV Unplugged)',
        'Duvet - Acoustic',
        'Garota de Ipanema (Acústico)',
        'Garota de Ipanema (Versão Acústica)',
        'Holocene - Tiny Desk Concert',
        'Holocene (Tiny Desk Concert)',
        'The Hardest Thing (World Cafe Session)',
    ])('%s is a live or acoustic take', (title) => {
        expect(isLiveVersion({ title, author: 'Artist' })).toBe(true)
    })

    test.each([
        'Live Forever',
        'Live in the Moment',
        'Oasis - Live Forever',
        'Portugal. The Man - Live in the Moment',
        'Alive',
        'Vivo Por Ela',
        'Stronger',
        'Concerto Para Uma Voz',
    ])('%s is the studio song', (title) => {
        expect(isLiveVersion({ title, author: 'Artist' })).toBe(false)
    })

    test('live session channels count', () => {
        expect(isLiveVersion({ title: 'Song', author: 'KEXP' })).toBe(true)
        expect(
            isLiveVersion({
                title: 'Song',
                author: 'World Cafe and julia jacklin',
            }),
        ).toBe(true)
        expect(isLiveVersion({ title: 'Song', author: 'Live' })).toBe(false)
        expect(isLiveVersion({ title: 'Song', author: 'Colors' })).toBe(false)
    })

    test('handles missing fields', () => {
        expect(isLiveVersion({})).toBe(false)
    })
})
