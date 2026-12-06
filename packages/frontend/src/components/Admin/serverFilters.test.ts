import { describe, expect, test } from 'vitest'
import { applyServerFilters, parseServerFilters } from './serverFilters'
import { servers } from '@/test/adminFixtures'

const rows = servers().servers
const ids = (q: string) =>
    applyServerFilters(rows, parseServerFilters(new URLSearchParams(q))).map(
        (r) => r.guildId,
    )

describe('server filters', () => {
    test('no params keeps every row', () => {
        expect(ids('')).toEqual(['100', '200', '300'])
    })
    test('health is a multi select and ignores unknown states', () => {
        expect(ids('health=active,left,bogus')).toEqual(['100', '300'])
    })
    test('presence, source and played', () => {
        expect(ids('presence=left')).toEqual(['300'])
        expect(ids('presence=in')).toEqual(['100', '200'])
        expect(ids('source=_none')).toEqual(['200'])
        expect(ids('source=topgg')).toEqual(['100'])
        expect(ids('played=no')).toEqual(['300'])
        expect(ids('played=yes&presence=in')).toEqual(['100', '200'])
    })
})
