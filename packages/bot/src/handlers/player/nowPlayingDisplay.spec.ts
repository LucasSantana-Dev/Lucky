import { partial } from '../../../tests/utils/partial.js'
const mockWarnLog = jest.fn()
const mockDebugLog = jest.fn()
const mockTranslatorForInteraction = jest.fn()
const mockCreateNowPlayingButtons = jest.fn()
const mockGetAutoplayCount = jest.fn()

jest.mock('@lucky/shared/utils', () => ({
    debugLog: mockDebugLog,
    errorLog: jest.fn(),
    warnLog: mockWarnLog,
    infoLog: jest.fn(),
    successLog: jest.fn(),
}))

jest.mock('@lucky/shared/config', () => ({
    constants: {
        MAX_AUTOPLAY_TRACKS: 50,
    },
}))

jest.mock('../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: (...args: unknown[]) =>
        mockTranslatorForInteraction(...args),
}))

jest.mock('../../utils/music/autoplayManager', () => ({
    getAutoplayCount: (...args: unknown[]) => mockGetAutoplayCount(...args),
}))

jest.mock('../../utils/music/buttonComponents', () => ({
    createNowPlayingButtons: (...args: unknown[]) =>
        mockCreateNowPlayingButtons(...args),
}))

jest.mock('../../lastfm', () => ({
    isLastFmConfigured: jest.fn(),
    getSessionKeyForUser: jest.fn(),
    getTrackMetadata: jest.fn(),
    isLastFmInvalidSessionError: jest.fn(),
    handleDeadLastFmSession: jest.fn(),
    updateNowPlaying: jest.fn(),
    scrobble: jest.fn(),
}))

jest.mock('../../utils/music/skipReasonMap', () => ({
    getSkipReasonEmojis: () => ['👎', '😴', '🎸', '🔁'],
}))

jest.mock('./lastfmScrobbler', () => ({
    clearLastFmTrackTiming: jest.fn(),
}))

import type { Track, GuildQueue } from 'discord-player'
import {
    ChannelType,
    type TextChannel,
    type Guild,
    type Message,
    type EmbedBuilder,
} from 'discord.js'
import {
    sendNowPlayingEmbed,
    cleanupGuildState,
    moveNowPlayingPanel,
    getSongInfoMessage,
    notePanelChannelMessage,
    refreshNowPlayingPanel,
    registerNowPlayingMessage,
    repostNowPlayingPanel,
} from './nowPlayingDisplay'
import { translatorFor } from '../../i18n'
import { MUSIC_ACTION_STYLE } from '../../utils/music/musicActionStyle'

type SentPayload = { embeds: EmbedBuilder[]; components: unknown[] }

describe('nowPlayingDisplay', () => {
    let mockQueue: Partial<GuildQueue>
    let mockTrack: Partial<Track>
    let mockGuild: Partial<Guild>
    let mockChannel: Partial<TextChannel>
    let mockMessage: Partial<Message>

    const sentPayload = (): SentPayload =>
        (mockChannel.send as jest.Mock).mock.calls[0][0] as SentPayload

    beforeEach(() => {
        jest.clearAllMocks()
        mockTranslatorForInteraction.mockResolvedValue(translatorFor('en'))
        mockCreateNowPlayingButtons.mockReturnValue(['panel-row'])
        mockGetAutoplayCount.mockResolvedValue(3)

        mockGuild = partial({
            id: 'guild-123',
        })

        mockChannel = partial({
            id: 'channel-456',
            send: jest.fn(),
        })

        mockMessage = partial({
            id: 'message-789',
            react: jest.fn().mockResolvedValue(undefined),
            edit: jest.fn().mockResolvedValue(undefined),
        })

        mockTrack = {
            title: 'Test Track',
            author: 'Test Artist',
            url: 'https://example.com/track',
            thumbnail: 'https://example.com/thumb.png',
            duration: '3:30',
            durationMS: 210000,
            requestedBy: null,
        }

        mockQueue = {
            guild: mockGuild as Guild,
            metadata: {
                channel: mockChannel as TextChannel,
            },
            currentTrack: mockTrack as Track,
            node: partial({ isPaused: () => false }),
            tracks: partial({ toArray: () => [], size: 0 }),
            repeatMode: 0,
        }

        ;(mockChannel.send as jest.Mock).mockResolvedValue(mockMessage)
    })

    describe('compact layout', () => {
        it('shows the track with its cover and what comes next', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            const embed = sentPayload().embeds[0].data
            expect(embed.author?.name).toBe('▶️ Now playing')
            expect(embed.title).toBe('Test Track')
            expect(embed.url).toBe('https://example.com/track')
            expect(embed.description).toMatch(
                /^Test Artist · 3:30 · ends <t:\d+:R>\n\n⏭️ Nothing queued\. Use \/play to add songs\.$/,
            )
            expect(embed.color).toBe(MUSIC_ACTION_STYLE.nowPlaying.color)
            expect(embed.image?.url).toBe('https://example.com/thumb.png')
            expect(embed.thumbnail).toBeUndefined()
            expect(embed.fields).toBeUndefined()
        })

        it('names the next track and how many follow it', async () => {
            ;(mockQueue as { tracks: unknown }).tracks = {
                toArray: () => [
                    { title: 'Next [Song]' },
                    { title: 'Later' },
                    { title: 'Last' },
                ],
                size: 3,
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.description).toContain(
                '⏭️ Up next: Next \\[Song\\] (+2 in queue)',
            )
        })

        const voiceIn = (serverMute: boolean, speak = true) => {
            const me = { permissionsIn: () => ({ has: () => speak }) }
            return {
                me: {
                    ...me,
                    voice: {
                        channel: { type: ChannelType.GuildVoice },
                        serverMute,
                        guild: { members: { me } },
                    },
                },
            }
        }

        it.each([
            ['server-muted', voiceIn(true), 'turn off **Server Mute**'],
            ['refused Speak', voiceIn(false, false), 'Allow **Speak**'],
        ])('says nobody hears the song while %s', async (_n, members, how) => {
            ;(mockGuild as { members: unknown }).members = members

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            const { description } = sentPayload().embeds[0].data
            expect(description).toMatch(/⏭️ .+\n\n🔇 .+/)
            expect(description).toContain(how)
        })

        it('says nothing about sound while it can be heard', async () => {
            ;(mockGuild as { members: unknown }).members = voiceIn(false)

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.description).not.toContain('🔇')
        })

        it('says autoplay picks the next one when the queue is empty', async () => {
            ;(mockQueue as { repeatMode: number }).repeatMode = 3

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.description).toContain(
                'Up next: autoplay picks something similar',
            )
        })

        it('heads the card with Paused while paused', async () => {
            ;(mockQueue as { node: unknown }).node = { isPaused: () => true }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.author?.name).toBe('⏸️ Paused')
        })

        it('resolves the guild language from the queue guild', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(mockTranslatorForInteraction).toHaveBeenCalledWith({
                guildId: 'guild-123',
                guild: mockGuild,
            })
        })

        it('sends the panel rows with localized labels', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(mockCreateNowPlayingButtons).toHaveBeenCalledWith(
                mockQueue,
                expect.objectContaining({
                    pause: 'Pause',
                    skip: 'Skip',
                    loop: expect.objectContaining({ off: 'Repeat' }),
                }),
            )
            expect(sentPayload().components).toEqual(['panel-row'])
        })

        it('puts the requester in the footer of a requested track', async () => {
            mockTrack.requestedBy = {
                username: 'alice',
            } as Track['requestedBy']

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.footer?.text).toBe(
                'Requested by alice',
            )
        })

        it('keeps the footer to the requester on an album track', async () => {
            mockTrack.requestedBy = {
                username: 'alice',
            } as Track['requestedBy']
            mockTrack.playlist = partial({
                type: 'album',
                title: 'Abbey Road',
                tracks: [{ url: 'https://example.com/other' }, mockTrack],
            })

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.footer?.text).toBe(
                'Requested by alice',
            )
        })

        it('has no footer for a requested track without a requester', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.footer).toBeUndefined()
        })

        it('puts the autoplay line and count in the footer and the why under the title', async () => {
            ;(mockTrack as { metadata: unknown }).metadata = {
                recommendationReason: 'seed similar • liked artist',
                recommendationWhy: { kind: 'similar', song: 'Seed *Song*' },
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            const data = sentPayload().embeds[0].data
            expect(data.footer?.text).toBe(
                '✨ Autoplay from your session listening history · 3/50 songs',
            )
            expect(data.description).toContain(
                '\n-# 🔗 Similar to Seed \\*Song\\*',
            )
            expect(data.description).not.toContain('seed similar')
        })

        it('says it was autoplay when a pick has no readable why', async () => {
            ;(mockTrack as { metadata: unknown }).metadata = {
                recommendationReason: 'seed similar',
                recommendationWhy: { kind: 'nope' },
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(sentPayload().embeds[0].data.description).toContain(
                '-# 🔄 Picked by autoplay',
            )
        })

        it('keeps the autoplay footer to the label and the count', async () => {
            ;(mockTrack as { metadata: unknown }).metadata = {
                recommendationSource: 'lastfm',
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(sentPayload().embeds[0].data.footer?.text).toBe(
                '✨ Autoplay from your session listening history · 3/50 songs',
            )
        })

        it('cuts a title past the Discord limit and drops a non-web link', async () => {
            mockTrack.title = 'x'.repeat(300)
            mockTrack.url = 'file:///tmp/a.mp3'

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            const data = sentPayload().embeds[0].data
            expect(data.title).toHaveLength(256)
            expect(data.title?.endsWith('…')).toBe(true)
            expect(data.url).toBeUndefined()
        })

        it('counts down to the end of the track from where it is', async () => {
            jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000_000)
            ;(mockQueue as { node: unknown }).node = {
                isPaused: () => false,
                playbackTime: 60_000,
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            // 210 s long, 60 s in: ends 150 s from now.
            expect(sentPayload().embeds[0].data.description).toContain(
                `ends <t:${1_000_000_000 + 150}:R>`,
            )
            jest.restoreAllMocks()
        })

        it('shows no countdown while paused', async () => {
            ;(mockQueue as { node: unknown }).node = { isPaused: () => true }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.description).not.toContain(
                '<t:',
            )
        })

        it('never splits an emoji when it cuts a long title', async () => {
            mockTrack.title = `${'x'.repeat(254)}🎵🎵🎵`

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.title).toBe(
                `${'x'.repeat(254)}…`,
            )
        })

        it('shows no why line on a song someone asked for', async () => {
            ;(mockTrack as { metadata: unknown }).metadata = {
                recommendationWhy: { kind: 'taste' },
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(sentPayload().embeds[0].data.description).not.toContain('-#')
        })

        it('never renders an empty title or author', async () => {
            mockTrack.title = ''
            mockTrack.author = ''
            mockTrack.duration = '0:00'

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            const data = sentPayload().embeds[0].data
            expect(data.title).toBe('Unknown track')
            expect(data.description).toMatch(
                /^Unknown artist · ends <t:\d+:R>\n/,
            )
            expect(data.description).not.toContain('0:00')
        })
    })

    describe('skip-reason reactions', () => {
        it('does not prefill reactions on a requested track', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(mockMessage.react).not.toHaveBeenCalled()
        })

        it('prefills the reactions on an autoplay pick', async () => {
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockMessage.react).toHaveBeenCalledTimes(4)
        })

        it('removes the whole skip-reason reaction when the reused message moves to a requested track', async () => {
            const wholeRemove = jest.fn().mockResolvedValue(undefined)
            const ownRemove = jest.fn().mockResolvedValue(undefined)
            const otherRemove = jest.fn().mockResolvedValue(undefined)
            const reused = {
                id: 'reused-message',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
                reactions: {
                    cache: new Map([
                        [
                            '👎',
                            {
                                me: true,
                                remove: wholeRemove,
                                users: { remove: ownRemove },
                            },
                        ],
                        [
                            '🔥',
                            {
                                me: false,
                                remove: otherRemove,
                                users: { remove: otherRemove },
                            },
                        ],
                    ]),
                },
            }
            mockGuild.id = 'guild-reused'
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn().mockResolvedValue(reused),
            }
            // First send registers the message for this guild.
            ;(mockChannel.send as jest.Mock).mockResolvedValue(reused)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(reused.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            // Listeners' votes go too, not only the bot's.
            expect(wholeRemove).toHaveBeenCalledTimes(1)
            expect(ownRemove).not.toHaveBeenCalled()
            expect(otherRemove).not.toHaveBeenCalled()
        })

        it('takes back only its own reaction without Manage Messages', async () => {
            const wholeRemove = jest
                .fn()
                .mockRejectedValue(new Error('Missing Permissions'))
            const ownRemove = jest.fn().mockResolvedValue(undefined)
            const reused = {
                id: 'reused-no-perms',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
                reactions: {
                    cache: new Map([
                        [
                            '👎',
                            {
                                me: true,
                                remove: wholeRemove,
                                users: { remove: ownRemove },
                            },
                        ],
                    ]),
                },
            }
            mockGuild.id = 'guild-reused-no-perms'
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn().mockResolvedValue(reused),
            }
            ;(mockChannel.send as jest.Mock).mockResolvedValue(reused)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(wholeRemove).toHaveBeenCalledTimes(1)
            expect(ownRemove).toHaveBeenCalledTimes(1)
        })

        it('keeps its reactions when the reused message moves to another autoplay pick', async () => {
            const ownRemove = jest.fn().mockResolvedValue(undefined)
            const reused = {
                id: 'reused-autoplay',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
                reactions: {
                    cache: new Map([
                        ['👎', { me: true, users: { remove: ownRemove } }],
                    ]),
                },
            }
            mockGuild.id = 'guild-reused-autoplay'
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn().mockResolvedValue(reused),
            }
            ;(mockChannel.send as jest.Mock).mockResolvedValue(reused)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(ownRemove).not.toHaveBeenCalled()
        })
    })

    describe('emoji prefill logging', () => {
        it('logs once per guild when emoji prefill fails', async () => {
            const reactError = new Error('Missing Permissions')
            ;(reactError as any).code = 50013
            ;(mockMessage.react as jest.Mock).mockRejectedValue(reactError)

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining(
                        'Failed to prefill skip-reason emojis',
                    ),
                    data: expect.objectContaining({
                        guildId: 'guild-123',
                        errorCode: 50013,
                    }),
                }),
            )
        })

        it('does not log duplicate warnings for same guild in session', async () => {
            // A guild of its own: the warned-guild set is module state, and
            // the test above already warned for guild-123.
            mockGuild.id = 'guild-duplicate-warning'
            const reactError = new Error('Missing Permissions')
            ;(reactError as any).code = 50013
            ;(mockMessage.react as jest.Mock).mockRejectedValue(reactError)

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )
            expect(mockWarnLog).toHaveBeenCalledTimes(1)
            mockWarnLog.mockClear()

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockWarnLog).not.toHaveBeenCalled()
        })

        it('logs partial emoji prefill as debug message', async () => {
            mockGuild.id = 'guild-partial'
            let callCount = 0
            ;(mockMessage.react as jest.Mock).mockImplementation(() => {
                callCount++
                if (callCount === 1) {
                    return Promise.reject(new Error('Missing Permissions'))
                }
                return Promise.resolve(undefined)
            })

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockDebugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: expect.stringContaining(
                        'Sent now playing message',
                    ),
                    data: expect.objectContaining({
                        emojiPrefill: expect.objectContaining({
                            successCount: 3,
                            attemptedCount: 4,
                            allSuccessful: false,
                        }),
                    }),
                }),
            )
        })

        it('includes emoji prefill stats in now-playing message debug log', async () => {
            mockGuild.id = 'guild-stats'
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockDebugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Sent now playing message to channel',
                    data: expect.objectContaining({
                        guildId: 'guild-stats',
                        emojiPrefill: expect.objectContaining({
                            successCount: 4,
                            attemptedCount: 4,
                            allSuccessful: true,
                        }),
                    }),
                }),
            )
        })

        it('handles emoji prefill failure gracefully without throwing', async () => {
            ;(mockMessage.react as jest.Mock).mockRejectedValue(
                new Error('Missing Permissions'),
            )

            await expect(
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    true,
                ),
            ).resolves.not.toThrow()
        })

        it('extracts error code from discord error object', async () => {
            mockGuild.id = 'guild-code-obj'
            const reactError = new Error('Missing Permissions')
            ;(reactError as any).code = 50013
            ;(mockMessage.react as jest.Mock).mockRejectedValue(reactError)

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        errorCode: 50013,
                    }),
                }),
            )
        })

        it('extracts error code from error message when not in code property', async () => {
            mockGuild.id = 'guild-code-msg'
            const reactError = new Error('Discord API error 50013')
            ;(mockMessage.react as jest.Mock).mockRejectedValue(reactError)

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockWarnLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        errorCode: '50013',
                    }),
                }),
            )
        })

        it('updates existing message with emoji reactions and logs stats', async () => {
            const mockExistingMessage = {
                id: 'existing-message-id',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
            }
            ;(mockChannel.messages as any) = {
                fetch: jest.fn().mockResolvedValue(mockExistingMessage),
            }

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )

            expect(mockDebugLog).toHaveBeenCalledWith(
                expect.objectContaining({
                    message: 'Updated now playing message in channel',
                }),
            )
        })
    })

    // The controls were edited in place on every track, so once the chat
    // moved on an autoplay pick updated a message nobody could see.
    describe('buried controls', () => {
        const setup = (newerCount: number) => {
            const previous = {
                id: 'previous-message',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
                delete: jest.fn().mockResolvedValue(undefined),
            }
            const fresh = {
                id: 'fresh-message',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
            }
            const newer = new Map(
                Array.from({ length: newerCount }, (_, i) => [`m${i}`, {}]),
            )
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn(async (arg: unknown) => {
                    if (typeof arg !== 'string') return newer
                    return arg === fresh.id ? fresh : previous
                }),
            }
            return { previous, fresh }
        }

        const playTwice = async (previous: object, fresh: object) => {
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(previous)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(fresh)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                true,
            )
        }

        it('reposts the controls at the bottom once other messages bury them', async () => {
            mockGuild.id = 'guild-buried'
            // One message under the controls is enough on a track change.
            const { previous, fresh } = setup(1)

            await playTwice(previous, fresh)

            // The old copy goes, so the chat keeps a single panel.
            expect(previous.delete).toHaveBeenCalledTimes(1)
            expect(previous.edit).not.toHaveBeenCalled()
            expect(mockChannel.send).toHaveBeenCalledTimes(2)
            expect(mockChannel.messages?.fetch).toHaveBeenCalledWith({
                after: 'previous-message',
                limit: 1,
            })
        })

        it('edits the controls in place while they are still the last message', async () => {
            mockGuild.id = 'guild-visible'
            const { previous, fresh } = setup(0)

            await playTwice(previous, fresh)

            expect(previous.edit).toHaveBeenCalledTimes(1)
            expect(previous.edit).not.toHaveBeenCalledWith(
                expect.objectContaining({ components: [] }),
            )
            expect(previous.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(previous.delete).not.toHaveBeenCalled()
            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })

        it('takes the buttons off the old copy when it cannot be deleted', async () => {
            mockGuild.id = 'guild-delete-fails'
            const { previous, fresh } = setup(5)
            previous.delete.mockRejectedValue(new Error('Unknown Message'))

            await playTwice(previous, fresh)

            expect(previous.edit).toHaveBeenCalledWith({ components: [] })
            expect(mockChannel.send).toHaveBeenCalledTimes(2)
        })

        it('updates in place, without a second copy, when the buttons cannot be removed', async () => {
            mockGuild.id = 'guild-strip-fails'
            const { previous, fresh } = setup(5)
            previous.delete.mockRejectedValue(new Error('Missing Access'))
            previous.edit.mockImplementation(async (payload: unknown) => {
                if ((payload as { embeds?: unknown }).embeds) return undefined
                throw new Error('Missing Access')
            })

            await playTwice(previous, fresh)

            expect(previous.edit).toHaveBeenCalledWith({ components: [] })
            expect(previous.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })

        it('keeps a /play reply on the asked track and posts the next one below', async () => {
            mockGuild.id = 'guild-play-reply'
            const { previous, fresh } = setup(0)
            registerNowPlayingMessage(
                'guild-play-reply',
                'previous-message',
                'channel-456',
                undefined,
                undefined,
                true,
            )

            // The asked track takes the /play reply over in place.
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            expect(previous.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(mockChannel.send).not.toHaveBeenCalled()

            // The next track leaves it: buttons off, card untouched, new panel.
            previous.edit.mockClear()
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(fresh)
            const next = { ...mockTrack, url: 'https://example.com/next' }
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                next as Track,
                true,
            )
            expect(previous.edit).toHaveBeenCalledTimes(1)
            expect(previous.edit).toHaveBeenCalledWith({ components: [] })
            expect(previous.delete).not.toHaveBeenCalled()
            expect(mockChannel.send).toHaveBeenCalledTimes(1)

            // From then on the bot's own panel is edited in place.
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                { ...mockTrack, url: 'https://example.com/third' } as Track,
                true,
            )
            expect(fresh.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })

        it('edits a /play reply in place when it cannot drop its buttons', async () => {
            mockGuild.id = 'guild-play-reply-locked'
            const { previous } = setup(0)
            registerNowPlayingMessage(
                'guild-play-reply-locked',
                'previous-message',
                'channel-456',
                'https://example.com/asked',
                false,
                true,
            )
            previous.edit.mockImplementation(async (payload: unknown) => {
                if ((payload as { embeds?: unknown }).embeds) return undefined
                throw new Error('Missing Access')
            })

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(previous.edit).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(mockChannel.send).not.toHaveBeenCalled()
        })

        it('posts one replacement when two tracks start at once', async () => {
            mockGuild.id = 'guild-concurrent'
            const { previous, fresh } = setup(5)
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(previous)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            ;(mockChannel.send as jest.Mock).mockResolvedValue(fresh)

            await Promise.all([
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    true,
                ),
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    true,
                ),
            ])

            // The second send sees the replacement, not the old message.
            expect(previous.delete).toHaveBeenCalledTimes(1)
        })
    })

    describe('keeping the panel current during a song', () => {
        const panelSetup = (guildId: string, newerCount = 0) => {
            mockGuild.id = guildId
            const panel = {
                id: `${guildId}-panel`,
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
                delete: jest.fn().mockResolvedValue(undefined),
            }
            const fresh = {
                id: `${guildId}-fresh`,
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
            }
            const newer = new Map(
                Array.from({ length: newerCount }, (_, i) => [`m${i}`, {}]),
            )
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn(async (arg: unknown) => {
                    if (typeof arg !== 'string') return newer
                    return arg === fresh.id ? fresh : panel
                }),
            }
            ;(mockChannel.send as jest.Mock)
                .mockResolvedValueOnce(panel)
                .mockResolvedValueOnce(fresh)
            return { panel, fresh }
        }

        afterEach(() => jest.useRealTimers())

        it('redraws the panel in place, e.g. after a pause', async () => {
            const { panel } = panelSetup('guild-refresh')
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            ;(mockQueue as { node: unknown }).node = { isPaused: () => true }

            await expect(
                refreshNowPlayingPanel(mockQueue as GuildQueue),
            ).resolves.toBe(true)

            const payload = panel.edit.mock.calls[0][0] as SentPayload
            expect(payload.embeds[0].data.author?.name).toBe('⏸️ Paused')
            expect(payload.components).toEqual(['panel-row'])
            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })

        it('leaves a bare /play reply to the track start', async () => {
            mockGuild.id = 'guild-bare'
            registerNowPlayingMessage('guild-bare', 'reply', 'channel-456')

            await expect(
                refreshNowPlayingPanel(mockQueue as GuildQueue),
            ).resolves.toBe(false)
            expect(mockChannel.send).not.toHaveBeenCalled()
        })

        it('brings the panel back down once chat buries it mid-song', async () => {
            jest.useFakeTimers()
            const { panel, fresh } = panelSetup('guild-chatty', 3)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            for (let i = 0; i < 3; i++) {
                notePanelChannelMessage(
                    {
                        id: `chat-${i}`,
                        guildId: 'guild-chatty',
                        channelId: 'channel-456',
                    },
                    () => mockQueue as GuildQueue,
                )
            }
            expect(mockChannel.send).toHaveBeenCalledTimes(1)

            await jest.advanceTimersByTimeAsync(20_000)

            expect(mockChannel.send).toHaveBeenCalledTimes(2)
            expect(panel.delete).toHaveBeenCalledTimes(1)
            expect(getSongInfoMessage('guild-chatty')?.messageId).toBe(fresh.id)
        })

        it('ignores chat in other channels and a few stray messages', async () => {
            jest.useFakeTimers()
            panelSetup('guild-quiet', 5)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            for (let i = 0; i < 10; i++) {
                notePanelChannelMessage(
                    {
                        id: `other-${i}`,
                        guildId: 'guild-quiet',
                        channelId: 'another-channel',
                    },
                    () => mockQueue as GuildQueue,
                )
            }
            for (let i = 0; i < 2; i++) {
                notePanelChannelMessage(
                    {
                        id: `chat-${i}`,
                        guildId: 'guild-quiet',
                        channelId: 'channel-456',
                    },
                    () => mockQueue as GuildQueue,
                )
            }
            await jest.advanceTimersByTimeAsync(60_000)

            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })

        it('does not repost when the track changed meanwhile', async () => {
            panelSetup('guild-moved-on', 5)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            ;(mockQueue as { currentTrack: unknown }).currentTrack = {
                ...mockTrack,
                url: 'https://example.com/next',
            }

            await expect(
                repostNowPlayingPanel(mockQueue as GuildQueue),
            ).resolves.toBe(false)
            expect(mockChannel.send).toHaveBeenCalledTimes(1)
        })
    })

    describe('channel without write permission', () => {
        const missingAccess = () =>
            Object.assign(new Error('Missing Access'), { code: 50001 })

        beforeEach(() => cleanupGuildState('guild-123'))

        it('swallows 50001, warns once, and stops retrying on later tracks', async () => {
            ;(mockChannel.send as jest.Mock).mockRejectedValue(missingAccess())

            await expect(
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    false,
                ),
            ).resolves.toBeUndefined()
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(mockChannel.send).toHaveBeenCalledTimes(1)
            expect(mockWarnLog).toHaveBeenCalledTimes(1)
        })

        it('treats 50013 the same way', async () => {
            ;(mockChannel.send as jest.Mock).mockRejectedValue(
                Object.assign(new Error('Missing Permissions'), {
                    code: 50013,
                }),
            )

            await expect(
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    false,
                ),
            ).resolves.toBeUndefined()
        })

        it('tells the requester once which permission is missing', async () => {
            const dm = jest.fn().mockResolvedValue(undefined)
            ;(mockQueue.metadata as { requestedBy?: unknown }).requestedBy = {
                send: dm,
            }
            ;(mockChannel.send as jest.Mock).mockRejectedValue(missingAccess())

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(dm).toHaveBeenCalledTimes(1)
        })

        it('DMs the requester of the failed track, not the queue starter', async () => {
            const starterDm = jest.fn().mockResolvedValue(undefined)
            const trackDm = jest.fn().mockResolvedValue(undefined)
            ;(mockQueue.metadata as { requestedBy?: unknown }).requestedBy = {
                send: starterDm,
            }
            mockTrack.requestedBy = { username: 'other', send: trackDm } as any
            ;(mockChannel.send as jest.Mock).mockRejectedValue(missingAccess())

            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )

            expect(trackDm).toHaveBeenCalledTimes(1)
            expect(starterDm).not.toHaveBeenCalled()
        })

        it('remembers every unwritable channel, not only the last one', async () => {
            const metadata = mockQueue.metadata as { channel: unknown }
            const channelA = mockChannel
            const channelB = {
                ...mockChannel,
                id: 'channel-b',
                send: jest.fn().mockRejectedValue(missingAccess()),
            }
            ;(channelA.send as jest.Mock).mockRejectedValue(missingAccess())
            const play = () =>
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    false,
                )

            await play()
            metadata.channel = channelB
            await play()
            metadata.channel = channelA
            await play()

            expect(channelA.send).toHaveBeenCalledTimes(1)
            expect(channelB.send).toHaveBeenCalledTimes(1)
        })

        it('still rethrows other send failures', async () => {
            ;(mockChannel.send as jest.Mock).mockRejectedValue(
                new Error('boom'),
            )

            await expect(
                sendNowPlayingEmbed(
                    mockQueue as GuildQueue,
                    mockTrack as Track,
                    false,
                ),
            ).rejects.toThrow('boom')
        })
    })

    describe('moveNowPlayingPanel (/control)', () => {
        const otherChannel = (send: jest.Mock) =>
            ({ id: 'channel-other', send }) as unknown as TextChannel

        it('strips the old panel and posts a new one in the asked channel', async () => {
            mockGuild.id = 'guild-move'
            const old = {
                id: 'old-panel',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
            }
            ;(mockChannel.messages as unknown) = {
                fetch: jest.fn().mockResolvedValue(old),
            }
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(old)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            const fresh = {
                id: 'fresh-panel',
                react: jest.fn().mockResolvedValue(undefined),
            }
            const target = otherChannel(jest.fn().mockResolvedValue(fresh))

            await expect(
                moveNowPlayingPanel(
                    mockQueue as GuildQueue,
                    target,
                    () => false,
                ),
            ).resolves.toBe('posted')

            expect(old.edit).toHaveBeenCalledWith({ components: [] })
            expect(target.send).toHaveBeenCalledWith(
                expect.objectContaining({ components: ['panel-row'] }),
            )
            expect(getSongInfoMessage('guild-move')).toEqual(
                expect.objectContaining({
                    messageId: 'fresh-panel',
                    channelId: 'channel-other',
                }),
            )
            // Later tracks update the panel in the new channel.
            expect(
                (mockQueue.metadata as { channel: TextChannel }).channel,
            ).toBe(target)
        })

        it('reports no access without a DM when it cannot post there', async () => {
            mockGuild.id = 'guild-move-denied'
            const dm = jest.fn().mockResolvedValue(undefined)
            ;(mockQueue.metadata as { requestedBy?: unknown }).requestedBy = {
                send: dm,
            }
            const target = otherChannel(
                jest.fn().mockRejectedValue(
                    Object.assign(new Error('Missing Access'), {
                        code: 50001,
                    }),
                ),
            )

            await expect(
                moveNowPlayingPanel(
                    mockQueue as GuildQueue,
                    target,
                    () => false,
                ),
            ).resolves.toBe('no_access')
            expect(dm).not.toHaveBeenCalled()
        })

        it('keeps the old panel and channel when the new post fails', async () => {
            mockGuild.id = 'guild-move-keep'
            const old = {
                id: 'kept-panel',
                edit: jest.fn().mockResolvedValue(undefined),
                react: jest.fn().mockResolvedValue(undefined),
            }
            ;(mockChannel.send as jest.Mock).mockResolvedValueOnce(old)
            await sendNowPlayingEmbed(
                mockQueue as GuildQueue,
                mockTrack as Track,
                false,
            )
            const target = otherChannel(
                jest.fn().mockRejectedValue(
                    Object.assign(new Error('Missing Access'), {
                        code: 50001,
                    }),
                ),
            )

            await expect(
                moveNowPlayingPanel(
                    mockQueue as GuildQueue,
                    target,
                    () => false,
                ),
            ).resolves.toBe('no_access')

            expect(old.edit).not.toHaveBeenCalled()
            expect(getSongInfoMessage('guild-move-keep')).toEqual(
                expect.objectContaining({
                    messageId: 'kept-panel',
                    channelId: 'channel-456',
                }),
            )
            expect(
                (mockQueue.metadata as { channel: TextChannel }).channel,
            ).toBe(mockChannel)
        })

        it('reads the autoplay flag from the track it renders', async () => {
            mockGuild.id = 'guild-move-flag'
            const isAutoplay = jest.fn(() => true)
            const target = otherChannel(
                jest.fn().mockResolvedValue({
                    id: 'flag-panel',
                    react: jest.fn().mockResolvedValue(undefined),
                }),
            )

            await moveNowPlayingPanel(
                mockQueue as GuildQueue,
                target,
                isAutoplay,
            )

            expect(isAutoplay).toHaveBeenCalledWith(mockTrack)
        })

        it('tries again in a channel that failed before, because it was asked for', async () => {
            mockGuild.id = 'guild-move-retry'
            const send = jest
                .fn()
                .mockRejectedValueOnce(
                    Object.assign(new Error('Missing Access'), { code: 50013 }),
                )
                .mockResolvedValueOnce({
                    id: 'after-fix',
                    react: jest.fn().mockResolvedValue(undefined),
                })
            const target = otherChannel(send)

            await moveNowPlayingPanel(
                mockQueue as GuildQueue,
                target,
                () => false,
            )
            await expect(
                moveNowPlayingPanel(
                    mockQueue as GuildQueue,
                    target,
                    () => false,
                ),
            ).resolves.toBe('posted')
            expect(send).toHaveBeenCalledTimes(2)
        })

        it('does nothing when no track is playing', async () => {
            mockGuild.id = 'guild-move-idle'
            ;(mockQueue as { currentTrack: unknown }).currentTrack = null
            const target = otherChannel(jest.fn())

            await expect(
                moveNowPlayingPanel(
                    mockQueue as GuildQueue,
                    target,
                    () => false,
                ),
            ).resolves.toBe('no_track')
            expect(target.send).not.toHaveBeenCalled()
        })
    })
})
