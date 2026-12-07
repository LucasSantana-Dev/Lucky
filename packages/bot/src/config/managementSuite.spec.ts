jest.mock('@lucky/shared/utils', () => ({
    warnLog: jest.fn(),
}))

import {
    MANAGEMENT_COMMAND_NAMES,
    __setManagementSuiteForTests,
    isManagementSuiteEnabled,
    refreshManagementSuite,
} from './managementSuite'
import {
    __resetFeatureHiddenCommandsForTests,
    isCommandHiddenByFeature,
    refreshFeatureHiddenCommands,
} from './commandFeatureFlags'
import { HOSTED_COMMAND_NAMES } from './hostedCommands'

describe('managementSuite', () => {
    beforeEach(() => {
        __setManagementSuiteForTests(false)
        __resetFeatureHiddenCommandsForTests()
    })

    it('turns on only when the flag reads true', async () => {
        await expect(refreshManagementSuite(async () => true)).resolves.toBe(
            true,
        )
        expect(isManagementSuiteEnabled()).toBe(true)
    })

    it('stays off when the flag cannot be read', async () => {
        await expect(
            refreshManagementSuite(async () => {
                throw new Error('db down')
            }),
        ).resolves.toBe(false)
        expect(isManagementSuiteEnabled()).toBe(false)
    })

    it('hides every management command from registration while the flag is off', async () => {
        await refreshFeatureHiddenCommands(async () => false)
        for (const name of MANAGEMENT_COMMAND_NAMES) {
            expect(isCommandHiddenByFeature(name)).toBe(true)
        }
        expect(isCommandHiddenByFeature('play')).toBe(false)
    })

    it('never lists a music command', () => {
        for (const name of MANAGEMENT_COMMAND_NAMES) {
            expect(HOSTED_COMMAND_NAMES.has(name)).toBe(false)
        }
        // /leaderboard ranks the server's most played tracks and artists
        // (track history), not XP: it is music and stays.
        expect(MANAGEMENT_COMMAND_NAMES).not.toContain('leaderboard')
    })
})
