import {
    BLOCKING_MAX_WAIT_MS,
    PROTECTED_BOUNDARY_MS,
    PROTECTED_MAX_WAIT_MS,
    RETURN_AFTER_MS,
    classifySession,
    planSwap,
    type SessionFacts,
} from './swapPlan'

const NOW = 1_800_000_000_000
const DAY = 24 * 60 * 60_000

const facts = (overrides: Partial<SessionFacts> = {}): SessionFacts => ({
    guildId: 'g',
    internal: false,
    humans: 2,
    requestedByHuman: true,
    priorPlayDays: 5,
    lastPriorPlayAt: NOW - DAY,
    remainingMs: 120_000,
    ...overrides,
})

describe('classifySession', () => {
    it.each<[string, Partial<SessionFacts>, string]>([
        [
            'first session with someone listening',
            { priorPlayDays: 0, lastPriorPlayAt: null },
            'blocking',
        ],
        [
            'first session even on an autoplay track',
            { priorPlayDays: 0, requestedByHuman: false },
            'blocking',
        ],
        [
            'first session alone in the call',
            { priorPlayDays: 0, humans: 1 },
            'blocking',
        ],
        [
            'first session with nobody in the call',
            { priorPlayDays: 0, humans: 0 },
            'cuttable',
        ],
        [
            "one of the owner's servers",
            { priorPlayDays: 0, internal: true },
            'cuttable',
        ],
        [
            'second session on a requested track',
            { priorPlayDays: 1 },
            'protected',
        ],
        [
            'third session on a requested track',
            { priorPlayDays: 2 },
            'protected',
        ],
        [
            'third session on an autoplay track',
            { priorPlayDays: 2, requestedByHuman: false },
            'cuttable',
        ],
        ['fourth session', { priorPlayDays: 3 }, 'cuttable'],
        [
            'a regular back after 30 days',
            { priorPlayDays: 9, lastPriorPlayAt: NOW - RETURN_AFTER_MS },
            'protected',
        ],
        [
            'a regular back after 29 days',
            { priorPlayDays: 9, lastPriorPlayAt: NOW - 29 * DAY },
            'cuttable',
        ],
    ])('%s is %s', (_label, overrides, tier) => {
        expect(classifySession(facts(overrides), NOW)).toBe(tier)
    })
})

describe('planSwap', () => {
    it('swaps at once with no priority sessions', () => {
        const plan = planSwap([facts({ guildId: 'a' })], NOW)
        expect(plan).toMatchObject({
            ready: true,
            reason: 'no_priority_sessions',
            waitingFor: [],
        })
        expect(plan.tiers.cuttable).toEqual(['a'])
    })

    it('waits for a first session until the blocking cap', () => {
        const first = facts({ guildId: 'new', priorPlayDays: 0 })
        expect(planSwap([first], NOW)).toMatchObject({
            ready: false,
            reason: 'blocking_session',
            waitingFor: ['new'],
        })
        expect(planSwap([first], NOW, BLOCKING_MAX_WAIT_MS)).toMatchObject({
            ready: true,
            reason: 'blocking_wait_over',
        })
    })

    it('waits for a protected session until its track is about to end', () => {
        const midTrack = facts({ guildId: 'p', priorPlayDays: 1 })
        expect(planSwap([midTrack], NOW)).toMatchObject({
            ready: false,
            reason: 'protected_mid_track',
            waitingFor: ['p'],
        })
        const atBoundary = facts({
            guildId: 'p',
            priorPlayDays: 1,
            remainingMs: PROTECTED_BOUNDARY_MS,
        })
        expect(planSwap([atBoundary], NOW)).toMatchObject({
            ready: true,
            reason: 'protected_at_boundary',
        })
    })

    it('treats a protected track of unknown length as mid-track, up to the cap', () => {
        const live = facts({
            guildId: 'p',
            priorPlayDays: 1,
            remainingMs: null,
        })
        expect(planSwap([live], NOW).ready).toBe(false)
        expect(planSwap([live], NOW, PROTECTED_MAX_WAIT_MS)).toMatchObject({
            ready: true,
            reason: 'protected_wait_over',
        })
    })

    it('keeps waiting for a first session after the protected cap', () => {
        const sessions = [
            facts({ guildId: 'new', priorPlayDays: 0 }),
            facts({ guildId: 'p', priorPlayDays: 1 }),
        ]
        expect(planSwap(sessions, NOW, PROTECTED_MAX_WAIT_MS)).toMatchObject({
            ready: false,
            reason: 'blocking_session',
        })
    })

    it('reports protected mid-track sessions even while a first session blocks', () => {
        const sessions = [
            facts({ guildId: 'new', priorPlayDays: 0 }),
            facts({ guildId: 'p', priorPlayDays: 1 }),
        ]
        expect(planSwap(sessions, NOW)).toMatchObject({
            reason: 'blocking_session',
            waitingFor: ['new'],
            protectedMidTrack: ['p'],
        })
    })

    it('counts a first session on autoplay as blocking', () => {
        expect(
            classifySession(
                facts({ priorPlayDays: 0, requestedByHuman: false }),
                NOW,
            ),
        ).toBe('blocking')
    })
})
