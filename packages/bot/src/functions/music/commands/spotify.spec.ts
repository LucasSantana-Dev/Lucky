import spotifyCommand from './spotify'

const interactionReplyMock = jest.fn()
const createErrorEmbedMock = jest.fn((title: string, description: string) => ({
    type: 'error',
    title,
    description,
}))
const buildPlatformAttribEmbedMock = jest.fn(
    (platform: string, body: Record<string, unknown>) => ({
        type: 'platform',
        platform,
        ...body,
    }),
)
const isSpotifyConfiguredMock = jest.fn()
const getByDiscordIdMock = jest.fn()
const unlinkMock = jest.fn()
const isEnabledMock = jest.fn()
const createWarningEmbedMock = jest.fn(
    (title: string, description: string) => ({
        title,
        description,
    }),
)

jest.mock('../../../i18n/translatorForInteraction', () => ({
    translatorForInteraction: jest.fn(async () =>
        jest
            .requireActual<typeof import('../../../i18n')>('../../../i18n')
            .translatorFor('en'),
    ),
}))
jest.mock('../../../utils/general/interactionReply', () => ({
    interactionReply: (...args: unknown[]) => interactionReplyMock(...args),
}))

jest.mock('../../../utils/general/embeds', () => ({
    createErrorEmbed: (...args: Parameters<typeof createErrorEmbedMock>) =>
        createErrorEmbedMock(...args),
    createWarningEmbed: (...args: Parameters<typeof createWarningEmbedMock>) =>
        createWarningEmbedMock(...args),
}))

jest.mock('../../../utils/general/responseEmbeds', () => ({
    buildPlatformAttribEmbed: (
        ...args: Parameters<typeof buildPlatformAttribEmbedMock>
    ) => buildPlatformAttribEmbedMock(...args),
}))

jest.mock('../../../spotify', () => ({
    isSpotifyConfigured: (...args: unknown[]) =>
        isSpotifyConfiguredMock(...args),
}))

jest.mock('@lucky/shared/services', () => ({
    featureToggleService: {
        isEnabled: (...args: unknown[]) => isEnabledMock(...args),
    },
    spotifyLinkService: {
        getByDiscordId: (...args: unknown[]) => getByDiscordIdMock(...args),
        unlink: (...args: unknown[]) => unlinkMock(...args),
    },
}))

function createInteraction(subcommand = 'link') {
    return {
        user: { id: '123' },
        options: {
            getSubcommand: jest.fn(() => subcommand),
        },
    } as any
}

function getConnectUrlFromEmbed(): string {
    const lastCall = buildPlatformAttribEmbedMock.mock.calls.at(-1)
    if (!lastCall) {
        throw new Error('buildPlatformAttribEmbed was not called')
    }
    const [, body] = lastCall
    const description = String((body as any)?.description ?? '')
    const match = description.match(/\[Click here to connect\]\(([^)]+)\)/)
    if (!match) {
        throw new Error(
            `Expected connect link in embed description: ${description}`,
        )
    }
    return match[1]
}

describe('spotify command', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        isSpotifyConfiguredMock.mockReturnValue(true)
        isEnabledMock.mockResolvedValue(true)
        getByDiscordIdMock.mockResolvedValue(null)
        process.env.SPOTIFY_LINK_SECRET = 'test-secret'
        delete process.env.WEBAPP_BACKEND_URL
        delete process.env.WEBAPP_REDIRECT_URI
    })

    it('says the feature is off and links nothing while the flag is off', async () => {
        isEnabledMock.mockResolvedValue(false)

        await spotifyCommand.execute({
            interaction: createInteraction('link'),
        } as any)

        expect(isEnabledMock).toHaveBeenCalledWith('SPOTIFY_INTEGRATION', {
            userId: '123',
            guildId: undefined,
        })
        expect(interactionReplyMock).toHaveBeenCalledWith(
            expect.objectContaining({
                content: {
                    embeds: [
                        {
                            title: 'Feature unavailable',
                            description:
                                'This feature is turned off right now.',
                        },
                    ],
                    ephemeral: true,
                },
            }),
        )
        expect(buildPlatformAttribEmbedMock).not.toHaveBeenCalled()
    })

    describe('link subcommand', () => {
        it('generates connect link with WEBAPP_BACKEND_URL', async () => {
            process.env.WEBAPP_BACKEND_URL = 'https://api.lucassantana.tech/'

            await spotifyCommand.execute({
                interaction: createInteraction('link'),
            } as any)

            const url = getConnectUrlFromEmbed()
            expect(url).toContain(
                'https://api.lucassantana.tech/api/spotify/connect',
            )
        })

        it('shows error when not configured', async () => {
            isSpotifyConfiguredMock.mockReturnValue(false)

            await spotifyCommand.execute({
                interaction: createInteraction('link'),
            } as any)

            expect(createErrorEmbedMock).toHaveBeenCalledWith(
                'Spotify not configured',
                expect.any(String),
            )
        })

        it('shows error when cannot generate link', async () => {
            delete process.env.WEBAPP_BACKEND_URL
            delete process.env.WEBAPP_REDIRECT_URI

            await spotifyCommand.execute({
                interaction: createInteraction('link'),
            } as any)

            expect(createErrorEmbedMock).toHaveBeenCalledWith(
                'Cannot generate link',
                expect.any(String),
            )
        })
    })

    describe('unlink subcommand', () => {
        it('unlinks account when linked', async () => {
            getByDiscordIdMock.mockResolvedValue({
                spotifyId: 'spotify-123',
                accessToken: 'token',
                refreshToken: 'refresh',
                tokenExpiresAt: new Date(),
                spotifyUsername: 'test-user',
            })
            unlinkMock.mockResolvedValue(true)

            await spotifyCommand.execute({
                interaction: createInteraction('unlink'),
            } as any)

            expect(unlinkMock).toHaveBeenCalledWith('123')
            expect(buildPlatformAttribEmbedMock).toHaveBeenCalledWith(
                'spotify',
                expect.objectContaining({
                    title: expect.stringContaining('Disconnected'),
                }),
            )
        })

        it('shows error when not linked', async () => {
            getByDiscordIdMock.mockResolvedValue(null)

            await spotifyCommand.execute({
                interaction: createInteraction('unlink'),
            } as any)

            expect(createErrorEmbedMock).toHaveBeenCalledWith(
                'Not linked',
                expect.any(String),
            )
        })

        it('shows error when unlink fails', async () => {
            getByDiscordIdMock.mockResolvedValue({
                spotifyId: 'spotify-123',
                accessToken: 'token',
                refreshToken: 'refresh',
                tokenExpiresAt: new Date(),
                spotifyUsername: 'test-user',
            })
            unlinkMock.mockResolvedValue(false)

            await spotifyCommand.execute({
                interaction: createInteraction('unlink'),
            } as any)

            expect(createErrorEmbedMock).toHaveBeenCalledWith(
                'Error',
                expect.stringContaining('Failed to disconnect'),
            )
        })
    })

    describe('status subcommand', () => {
        it('shows linked status with username', async () => {
            getByDiscordIdMock.mockResolvedValue({
                spotifyId: 'spotify-123',
                accessToken: 'token',
                refreshToken: 'refresh',
                tokenExpiresAt: new Date(),
                spotifyUsername: 'test-user',
            })

            await spotifyCommand.execute({
                interaction: createInteraction('status'),
            } as any)

            expect(buildPlatformAttribEmbedMock).toHaveBeenCalledWith(
                'spotify',
                expect.objectContaining({
                    title: expect.stringContaining('linked'),
                    description: expect.stringContaining('test-user'),
                }),
            )
        })

        it('shows not linked when no link exists', async () => {
            getByDiscordIdMock.mockResolvedValue(null)

            await spotifyCommand.execute({
                interaction: createInteraction('status'),
            } as any)

            expect(createErrorEmbedMock).toHaveBeenCalledWith(
                'Not linked',
                expect.stringContaining('not linked'),
            )
        })
    })
})
