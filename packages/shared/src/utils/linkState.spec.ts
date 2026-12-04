import { describe, expect, it } from '@jest/globals'
import { LINK_STATE_TTL_SEC, signLinkState, verifyLinkState } from './linkState'

const ID = '123456789012345678'
const SECRET = 'link-secret'
const NOW = 1_800_000_000

describe('link state', () => {
    it('round-trips a fresh state', () => {
        const state = signLinkState(ID, SECRET, NOW)
        expect(verifyLinkState(state, SECRET, NOW + 60)).toBe(ID)
    })

    it('rejects a state after it expires', () => {
        const state = signLinkState(ID, SECRET, NOW)
        expect(
            verifyLinkState(state, SECRET, NOW + LINK_STATE_TTL_SEC + 1),
        ).toBeNull()
    })

    it('rejects a state signed with another secret', () => {
        const state = signLinkState(ID, 'other-secret', NOW)
        expect(verifyLinkState(state, SECRET, NOW)).toBeNull()
    })

    it('rejects a state whose expiry was pushed forward', () => {
        const [payload, exp, sig] = signLinkState(ID, SECRET, NOW).split('.')
        const tampered = `${payload}.${Number(exp) + 3600}.${sig}`
        expect(verifyLinkState(tampered, SECRET, NOW)).toBeNull()
    })

    it('rejects the old permanent format (id and signature only)', () => {
        const [payload, , sig] = signLinkState(ID, SECRET, NOW).split('.')
        expect(verifyLinkState(`${payload}.${sig}`, SECRET, NOW)).toBeNull()
    })

    it('rejects a state for a non-snowflake id', () => {
        const state = signLinkState('not-a-discord-id', SECRET, NOW)
        expect(verifyLinkState(state, SECRET, NOW)).toBeNull()
    })

    it('tolerates a signer clock up to a minute ahead', () => {
        const state = signLinkState(ID, SECRET, NOW + 30)
        expect(verifyLinkState(state, SECRET, NOW)).toBe(ID)
        const farAhead = signLinkState(ID, SECRET, NOW + 600)
        expect(verifyLinkState(farAhead, SECRET, NOW)).toBeNull()
    })

    it('rejects a value that is not a string', () => {
        const state = signLinkState(ID, SECRET, NOW)
        for (const value of [undefined, null, 42, [state, state], { state }]) {
            expect(verifyLinkState(value, SECRET, NOW)).toBeNull()
        }
    })
})
