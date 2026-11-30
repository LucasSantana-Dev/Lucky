jest.mock('@lucky/shared/utils', () => ({
    errorLog: jest.fn(),
    infoLog: jest.fn(),
    warnLog: jest.fn(),
}))

const mockVersion = jest.fn()
jest.mock('../../utils/general/botVersion', () => ({
    resolveBotVersion: () => mockVersion(),
}))

import { ChannelType, type Client } from 'discord.js'
import { SUPPORT_GUILD_ID } from '@lucky/shared/constants'
import { warnLog } from '@lucky/shared/utils'
import {
    buildUpdateEmbed,
    footerFor,
    pickHighlight,
    postReleaseUpdate,
} from './updatesChannel'
import { UPDATE_HIGHLIGHTS, type UpdateHighlight } from './highlights'

const entry = (version: string): UpdateHighlight => ({
    version,
    title: `Title ${version}`,
    summary: 'Summary',
    highlights: ['one', 'two'],
})

const BOT_ID = 'bot-1'

function makeClient(options: {
    type?: ChannelType
    recent?: unknown[]
    name?: string
}) {
    const crosspost = jest.fn().mockResolvedValue(undefined)
    const send = jest.fn().mockResolvedValue({ crosspost })
    const recent = options.recent ?? []
    const channel = {
        id: 'ann-1',
        name: options.name ?? '📣-announcements',
        type: options.type ?? ChannelType.GuildAnnouncement,
        send,
        messages: {
            fetch: jest.fn().mockResolvedValue({
                some: (fn: (m: unknown) => boolean) => recent.some(fn),
            }),
        },
    }
    const guild = {
        channels: {
            cache: {
                find: (fn: (c: unknown) => boolean) =>
                    [channel].find(fn) ?? undefined,
            },
        },
    }
    const client = {
        user: { id: BOT_ID },
        guilds: {
            cache: {
                get: (id: string) =>
                    id === SUPPORT_GUILD_ID ? guild : undefined,
            },
        },
        channels: { fetch: jest.fn().mockResolvedValue(channel) },
    } as unknown as Client
    return { client, send, crosspost, channel }
}

describe('updatesChannel', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        delete process.env.UPDATES_CHANNEL_ID
        delete process.env.UPDATES_CHANNEL_ENABLED
    })

    describe('pickHighlight', () => {
        const entries = [entry('2.90.0'), entry('2.92.0'), entry('2.95.0')]

        it('takes the newest entry at or below the running version', () => {
            expect(pickHighlight('2.92.0', entries)?.version).toBe('2.92.0')
            expect(pickHighlight('2.93.1', entries)?.version).toBe('2.92.0')
            expect(pickHighlight('3.0.0', entries)?.version).toBe('2.95.0')
        })

        it('returns null when every entry is newer or the version is unreadable', () => {
            expect(pickHighlight('2.89.9', entries)).toBeNull()
            expect(pickHighlight('dev', entries)).toBeNull()
        })
    })

    it('every shipped entry is short and product facing', () => {
        for (const item of UPDATE_HIGHLIGHTS) {
            expect(item.version).toMatch(/^\d+\.\d+\.\d+$/)
            expect(item.highlights.length).toBeLessThanOrEqual(5)
            const text = [item.title, item.summary, ...item.highlights].join(
                ' ',
            )
            expect(text).not.toMatch(/#\d{3,}|\bPR\b|commit|github/i)
        }
    })

    it('embed carries the version footer and the site links', () => {
        const json = buildUpdateEmbed(entry('2.92.0')).toJSON()
        expect(json.footer?.text).toBe('Lucky update · v2.92.0')
        expect(json.description).toContain('• one')
        expect(json.description).toContain('/invite')
    })

    it('posts the update and publishes it to followers', async () => {
        mockVersion.mockReturnValue('99.0.0')
        const { client, send, crosspost } = makeClient({})

        await postReleaseUpdate(client)

        expect(send).toHaveBeenCalledTimes(1)
        expect(send.mock.calls[0][0]).toMatchObject({
            allowedMentions: { parse: [] },
        })
        expect(crosspost).toHaveBeenCalledTimes(1)
    })

    it('does not post the same update twice', async () => {
        mockVersion.mockReturnValue('99.0.0')
        const latest = pickHighlight('99.0.0')
        if (!latest) throw new Error('no shipped entry')
        const { client, send } = makeClient({
            recent: [
                {
                    author: { id: BOT_ID },
                    embeds: [{ footer: { text: footerFor(latest) } }],
                },
            ],
        })

        await postReleaseUpdate(client)

        expect(send).not.toHaveBeenCalled()
    })

    it('posts without publishing in a plain text channel and warns', async () => {
        mockVersion.mockReturnValue('99.0.0')
        const { client, send, crosspost } = makeClient({
            type: ChannelType.GuildText,
        })

        await postReleaseUpdate(client)

        expect(send).toHaveBeenCalledTimes(1)
        expect(crosspost).not.toHaveBeenCalled()
        expect(warnLog).toHaveBeenCalled()
    })

    it('does nothing when disabled, with no entry, or outside the support server', async () => {
        const { client, send } = makeClient({ name: 'general' })
        mockVersion.mockReturnValue('99.0.0')
        await postReleaseUpdate(client)

        process.env.UPDATES_CHANNEL_ENABLED = 'false'
        await postReleaseUpdate(makeClient({}).client)
        delete process.env.UPDATES_CHANNEL_ENABLED

        mockVersion.mockReturnValue('0.1.0')
        const other = makeClient({})
        await postReleaseUpdate(other.client)

        expect(send).not.toHaveBeenCalled()
        expect(other.send).not.toHaveBeenCalled()
    })

    it('uses UPDATES_CHANNEL_ID when set', async () => {
        mockVersion.mockReturnValue('99.0.0')
        process.env.UPDATES_CHANNEL_ID = '123'
        const { client, send } = makeClient({ name: 'news' })

        await postReleaseUpdate(client)

        expect(client.channels.fetch).toHaveBeenCalledWith('123')
        expect(send).toHaveBeenCalledTimes(1)
    })
})
