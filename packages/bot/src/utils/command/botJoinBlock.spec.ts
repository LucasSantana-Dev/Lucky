import {
    ChannelType,
    PermissionFlagsBits,
    PermissionsBitField,
    type GuildMember,
    type VoiceBasedChannel,
} from 'discord.js'
import { botJoinBlock } from './botJoinBlock'

const { ViewChannel, Connect, Speak, MoveMembers, Administrator } =
    PermissionFlagsBits

function channel(
    permissions: bigint[] | null,
    options: { full?: boolean; type?: ChannelType } = {},
): VoiceBasedChannel {
    return {
        id: 'vc-1',
        type: options.type ?? ChannelType.GuildVoice,
        full: options.full ?? false,
        permissionsFor: () =>
            permissions && new PermissionsBitField(permissions),
    } as unknown as VoiceBasedChannel
}

const me = { id: 'bot', voice: { channelId: null } } as unknown as GuildMember

describe('botJoinBlock', () => {
    it('lets the bot into a channel with room and permissions', () => {
        expect(botJoinBlock(channel([ViewChannel, Connect, Speak]), me)).toBe(
            null,
        )
    })

    it.each([
        ['ViewChannel', [Connect, Speak]],
        ['Connect', [ViewChannel, Speak]],
        ['Speak', [ViewChannel, Connect]],
    ])('reports missing permissions without %s', (_name, permissions) => {
        expect(botJoinBlock(channel(permissions), me)).toBe(
            'missing_permissions',
        )
    })

    it('does not ask for Speak on a stage', () => {
        const stage = channel([ViewChannel, Connect], {
            type: ChannelType.GuildStageVoice,
        })
        expect(botJoinBlock(stage, me)).toBe(null)
    })

    it('reports a full channel', () => {
        const full = channel([ViewChannel, Connect, Speak], { full: true })
        expect(botJoinBlock(full, me)).toBe('full')
    })

    it.each([
        ['Move Members', [ViewChannel, Connect, Speak, MoveMembers]],
        ['Administrator', [Administrator]],
    ])('goes past the user limit with %s', (_name, permissions) => {
        expect(botJoinBlock(channel(permissions, { full: true }), me)).toBe(
            null,
        )
    })

    it('has nothing to say when the bot is already in that channel', () => {
        const inside = {
            id: 'bot',
            voice: { channelId: 'vc-1' },
        } as unknown as GuildMember
        expect(botJoinBlock(channel([], { full: true }), inside)).toBe(null)
    })

    it('does not block when the permissions are unknown', () => {
        expect(botJoinBlock(channel(null), me)).toBe(null)
        expect(botJoinBlock(channel([]), null)).toBe(null)
    })
})
