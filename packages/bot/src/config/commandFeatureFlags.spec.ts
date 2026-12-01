import {
    __resetFeatureHiddenCommandsForTests,
    isCommandHiddenByFeature,
    refreshFeatureHiddenCommands,
} from './commandFeatureFlags'
import {
    isCommandAvailableInGuild,
    splitCommandsForRegistration,
} from './hostedCommands'

jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
}))

describe('commandFeatureFlags', () => {
    beforeEach(() => {
        __resetFeatureHiddenCommandsForTests()
        delete process.env.HOSTED_MUSIC_ONLY_COMMANDS
    })

    it('hides /spotify before the flags are read', () => {
        expect(isCommandHiddenByFeature('spotify')).toBe(true)
        expect(isCommandHiddenByFeature('play')).toBe(false)
    })

    it('keeps /spotify out of registration and of every guild picker (help and the command count use the same check) while SPOTIFY_INTEGRATION is off', async () => {
        const isEnabled = jest.fn(async () => false)
        await refreshFeatureHiddenCommands(isEnabled)

        expect(isEnabled).toHaveBeenCalledWith('SPOTIFY_INTEGRATION')
        expect(isCommandAvailableInGuild('spotify', null)).toBe(false)
        const { global, guildOnly } = splitCommandsForRegistration([
            { name: 'play' },
            { name: 'spotify' },
        ])
        expect(global.map((c) => c.name)).toEqual(['play'])
        expect(guildOnly).toEqual([])
    })

    it('also drops it when every command is registered globally', async () => {
        process.env.HOSTED_MUSIC_ONLY_COMMANDS = 'false'
        await refreshFeatureHiddenCommands(async () => false)
        const { global } = splitCommandsForRegistration([
            { name: 'play' },
            { name: 'spotify' },
        ])
        expect(global.map((c) => c.name)).toEqual(['play'])
    })

    it('registers /spotify once the flag is on', async () => {
        await refreshFeatureHiddenCommands(async () => true)
        expect(isCommandAvailableInGuild('spotify', null)).toBe(true)
        const { global } = splitCommandsForRegistration([{ name: 'spotify' }])
        expect(global.map((c) => c.name)).toEqual(['spotify'])
    })

    it('keeps it hidden when the flag cannot be read', async () => {
        await refreshFeatureHiddenCommands(async () => {
            throw new Error('db down')
        })
        expect(isCommandHiddenByFeature('spotify')).toBe(true)
    })
})
