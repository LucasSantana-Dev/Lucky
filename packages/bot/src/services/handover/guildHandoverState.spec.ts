import {
    isGuildHandedOut,
    isGuildPausedForHandover,
    isGuildReceived,
    markGuildHandedOut,
    markGuildPausedForHandover,
    clearGuildPausedForHandover,
    clearGuildHandoverInFlight,
    guildReceivedAt,
    guildReceiving,
    handoverInFlightGuildIds,
    isGuildHandoverInFlight,
    markGuildHandoverInFlight,
    markGuildReceived,
    ownsGuild,
    setGuildReceiving,
    resetGuildHandoverStateForTests,
    shouldHandleGuildInteraction,
    unmarkGuildHandedOut,
} from './guildHandoverState'
import { setStandby } from './handoverState'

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

    it('tracks guilds being handed over right now', () => {
        markGuildHandoverInFlight('g1')
        expect(isGuildHandoverInFlight('g1')).toBe(true)
        expect(isGuildHandoverInFlight(null)).toBe(false)
        expect(handoverInFlightGuildIds()).toEqual(['g1'])
        clearGuildHandoverInFlight('g1')
        expect(handoverInFlightGuildIds()).toEqual([])
    })

    it('remembers when a guild was received and its running restore', async () => {
        markGuildReceived('g1', 1234)
        expect(guildReceivedAt('g1')).toBe(1234)
        expect(guildReceivedAt('g2')).toBeUndefined()
        const restore = Promise.resolve(true)
        setGuildReceiving('g1', restore)
        expect(guildReceiving('g1')).toBe(restore)
        setGuildReceiving('g1', null)
        expect(guildReceiving('g1')).toBeUndefined()
    })

    it('ownsGuild follows the role of this process', () => {
        markGuildHandedOut('g1')
        markGuildReceived('g2')
        expect(ownsGuild('g1')).toBe(false)
        expect(ownsGuild('g3')).toBe(true)
        setStandby(true)
        try {
            expect(ownsGuild('g2')).toBe(true)
            expect(ownsGuild('g3')).toBe(false)
        } finally {
            setStandby(false)
        }
    })
})
