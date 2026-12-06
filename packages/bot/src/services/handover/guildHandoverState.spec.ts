import {
    isGuildHandedOut,
    isGuildPausedForHandover,
    isGuildReceived,
    markGuildHandedOut,
    markGuildPausedForHandover,
    clearGuildPausedForHandover,
    markGuildReceived,
    resetGuildHandoverStateForTests,
    shouldHandleGuildInteraction,
    unmarkGuildHandedOut,
} from './guildHandoverState'

describe('guildHandoverState', () => {
    afterEach(() => resetGuildHandoverStateForTests())

    it('tracks handed-out guilds and gives them back', () => {
        expect(isGuildHandedOut('g1')).toBe(false)
        markGuildHandedOut('g1')
        expect(isGuildHandedOut('g1')).toBe(true)
        expect(isGuildHandedOut(null)).toBe(false)
        unmarkGuildHandedOut('g1')
        expect(isGuildHandedOut('g1')).toBe(false)
    })

    it('tracks guilds paused for a handover', () => {
        markGuildPausedForHandover('g1')
        expect(isGuildPausedForHandover('g1')).toBe(true)
        clearGuildPausedForHandover('g1')
        expect(isGuildPausedForHandover('g1')).toBe(false)
    })

    it('a standby answers only the guilds handed to it, and no DMs', () => {
        markGuildReceived('g1')
        expect(isGuildReceived('g1')).toBe(true)
        expect(shouldHandleGuildInteraction('g1', true)).toBe(true)
        expect(shouldHandleGuildInteraction('g2', true)).toBe(false)
        expect(shouldHandleGuildInteraction(null, true)).toBe(false)
    })

    it('an active bot answers everything except the guilds it handed over', () => {
        markGuildHandedOut('g1')
        expect(shouldHandleGuildInteraction('g1', false)).toBe(false)
        expect(shouldHandleGuildInteraction('g2', false)).toBe(true)
        expect(shouldHandleGuildInteraction(null, false)).toBe(true)
    })
})
