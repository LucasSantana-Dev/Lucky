import { PermissionFlagsBits } from 'discord.js'
import { dangerousRolePermissions } from './dangerousRolePermissions'

describe('dangerousRolePermissions', () => {
    it('returns nothing for a plain role', () => {
        const bits =
            PermissionFlagsBits.ViewChannel |
            PermissionFlagsBits.SendMessages |
            PermissionFlagsBits.Connect
        expect(
            dangerousRolePermissions({ permissions: { bitfield: bits } }),
        ).toEqual([])
        expect(dangerousRolePermissions({ permissions: '0' })).toEqual([])
        expect(dangerousRolePermissions({})).toEqual([])
    })

    it('flags Administrator from a bitfield, a string or a bigint', () => {
        expect(
            dangerousRolePermissions({ permissions: { bitfield: 8n } }),
        ).toEqual(['Administrator'])
        expect(dangerousRolePermissions({ permissions: '8' })).toEqual([
            'Administrator',
        ])
        expect(dangerousRolePermissions({ permissions: 8n })).toEqual([
            'Administrator',
        ])
    })

    it('lists every staff permission the role carries', () => {
        const bits =
            PermissionFlagsBits.ManageGuild | PermissionFlagsBits.BanMembers
        expect(dangerousRolePermissions({ permissions: bits })).toEqual([
            'Manage Server',
            'Ban Members',
        ])
    })

    it('fails closed on a malformed permissions string', () => {
        expect(
            dangerousRolePermissions({ permissions: 'not-a-number' }),
        ).toEqual(['Administrator'])
    })
})
