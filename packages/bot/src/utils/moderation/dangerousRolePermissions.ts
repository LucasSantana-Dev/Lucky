import { PermissionFlagsBits } from 'discord.js'

/**
 * Permissions that must never be handed out automatically on member join.
 * An autorole carrying any of them would give a stranger staff powers the
 * moment they accept an invite.
 */
const DANGEROUS_ROLE_PERMISSIONS: ReadonlyArray<[string, bigint]> = [
    ['Administrator', PermissionFlagsBits.Administrator],
    ['Manage Server', PermissionFlagsBits.ManageGuild],
    ['Manage Roles', PermissionFlagsBits.ManageRoles],
    ['Manage Channels', PermissionFlagsBits.ManageChannels],
    ['Manage Webhooks', PermissionFlagsBits.ManageWebhooks],
    ['Ban Members', PermissionFlagsBits.BanMembers],
    ['Kick Members', PermissionFlagsBits.KickMembers],
    ['Timeout Members', PermissionFlagsBits.ModerateMembers],
    ['Manage Messages', PermissionFlagsBits.ManageMessages],
    ['Mention @everyone', PermissionFlagsBits.MentionEveryone],
]

type RoleLike = {
    permissions?: { bitfield: bigint } | string | bigint | null
}

function toBits(role: RoleLike): bigint {
    const value = role.permissions
    if (value === undefined || value === null) return 0n
    if (typeof value === 'bigint') return value
    if (typeof value === 'string') {
        try {
            return BigInt(value)
        } catch {
            // Unknown shape: fail closed, treat as Administrator.
            return PermissionFlagsBits.Administrator
        }
    }
    return value.bitfield
}

/** Names of the dangerous permissions the role carries, empty when safe. */
export function dangerousRolePermissions(role: RoleLike): string[] {
    const bits = toBits(role)
    return DANGEROUS_ROLE_PERMISSIONS.filter(
        ([, flag]) => (bits & flag) === flag,
    ).map(([name]) => name)
}
