import test from 'node:test'
import assert from 'node:assert/strict'
import { scanSource, listTestFiles } from './verify-test-assertions.mjs'

const rules = (src, file = 'x.spec.ts') => scanSource(file, src).map((f) => f.rule)

test('literal-expect: expect(true).toBe(true) is flagged, a real subject is not', () => {
    assert.deepEqual(rules(`it('a', () => { expect(true).toBe(true) })`), ['literal-expect'])
    assert.deepEqual(rules(`it('a', () => { expect(1).toEqual(1) })`), ['literal-expect'])
    assert.deepEqual(rules(`it('a', () => { expect(f()).toBe(true) })`), [])
})

test('no-assertion: a body that only calls code is flagged', () => {
    assert.deepEqual(rules(`it('a', () => { svc.start(); svc.stop() })`), ['no-assertion'])
    assert.deepEqual(rules(`test('a', async () => { await run() })`), ['no-assertion'])
})

test('no-assertion: asserting helpers, it.each tables, supertest and node:assert count', () => {
    const helper = `
        function check(x) { expect(x).toBe(2) }
        const deeper = (x) => check(x)
        it('a', () => { deeper(f()) })`
    assert.deepEqual(rules(helper), [])
    const table = `it.each([['l', async () => { expect(f()).toBe(1) }]])('%s', async (_l, t) => { await t() })`
    assert.deepEqual(rules(table), [])
    assert.deepEqual(rules(`it('a', async () => { await request(app).get('/').expect(200) })`), [])
    assert.deepEqual(rules(`test('a', () => { assert.equal(f(), 1) })`, 'x.test.mjs'), [])
    assert.deepEqual(rules(`test('a', async ({ page }) => { await verifyBadge(page, 'x') })`), [])
})

test('hooks, skip and todo are not tests', () => {
    assert.deepEqual(rules(`test.beforeEach(async () => { await setup() })`), [])
    assert.deepEqual(rules(`it.skip('a', () => { run() })`), [])
    assert.deepEqual(rules(`test.describe('d', () => { prepare() })`), [])
    // ...but modifiers that still run the test are checked
    assert.deepEqual(rules(`it.only('a', () => { run() })`), ['no-assertion'])
})

test('conditional-only: every assertion under an if or in a catch is flagged', () => {
    assert.deepEqual(rules(`it('a', () => { const r = f(); if (r) { expect(r).toBe(1) } })`), ['conditional-only'])
    assert.deepEqual(
        rules(`it('a', async () => { try { await f() } catch (e) { expect(e.name).toBe('X') } })`),
        ['conditional-only'],
    )
    // a callback the runner may never call does not count either
    assert.deepEqual(rules(`it('a', () => { page.on('x', () => { expect(1 + n).toBe(2) }) })`), ['conditional-only'])
})

test('conditional-only: an unconditional assertion, expect.assertions or done() clears it', () => {
    assert.deepEqual(rules(`it('a', () => { const r = f(); expect(r).toBeDefined(); if (r) expect(r.x).toBe(1) })`), [])
    assert.deepEqual(rules(`it('a', () => { expect.assertions(1); run(() => { expect(g()).toBe(1) }) })`), [])
    assert.deepEqual(rules(`it('a', (done) => { store.get('k', (e) => { expect(e).toBeNull(); done() }) })`), [])
    assert.deepEqual(rules(`it('a', () => { list.forEach((x) => expect(x).toBe(1)) })`), [])
})

test('silent-skip: a bare early return before any assertion is flagged', () => {
    assert.deepEqual(rules(`it('a', () => { if (!process.env.X) return; expect(f()).toBe(1) })`), ['silent-skip'])
    assert.deepEqual(
        rules(`it('a', () => { if (!ok) { console.warn('PULADO: no X'); return } expect(f()).toBe(1) })`),
        [],
    )
    // narrowing after an assertion is not a skip
    assert.deepEqual(
        rules(`it('a', () => { const r = p(); expect(r.success).toBe(false); if (r.success) return; expect(r.error).toBeDefined() })`),
        [],
    )
})

test('swallowed-catch: a catch that asserts nothing is flagged, one that records the error is not', () => {
    assert.deepEqual(rules(`it('a', async () => { try { await f() } catch { } expect(g()).toBe(1) })`), ['swallowed-catch'])
    assert.deepEqual(
        rules(`it('a', () => { let t; try { f() } catch (err) { t = err } expect(t).toBe(x) })`),
        [],
    )
})

test('bare-throw: toThrow() with no argument is flagged, .not.toThrow() and a matcher are not', () => {
    assert.deepEqual(rules(`it('a', () => { expect(() => f()).toThrow() })`), ['bare-throw'])
    assert.deepEqual(rules(`it('a', async () => { await expect(f()).rejects.toThrow() })`), ['bare-throw'])
    assert.deepEqual(rules(`it('a', () => { expect(() => f()).not.toThrow() })`), [])
    assert.deepEqual(rules(`it('a', () => { expect(() => f()).toThrow('boom') })`), [])
})

test('length-gte-zero: a length is never negative', () => {
    assert.deepEqual(rules(`it('a', () => { expect(xs.length).toBeGreaterThanOrEqual(0) })`), ['length-gte-zero'])
    assert.deepEqual(rules(`it('a', () => { expect(xs.indexOf(y)).toBeGreaterThanOrEqual(0) })`), [])
})

test('vacuo-ok on the line silences a finding', () => {
    assert.deepEqual(rules(`it('a', () => { run() }) // vacuo-ok: smoke, crash is the failure`), [])
    assert.deepEqual(rules(`it('a', () => {\n  expect(true).toBe(true) // vacuo-ok: reached only after the guard\n})`), [])
})

test('the repo glob finds every package suite', async () => {
    const files = await listTestFiles()
    for (const pkg of ['backend', 'bot', 'frontend', 'shared']) {
        const n = files.filter((f) => f.includes(`/packages/${pkg}/`)).length
        assert.ok(n >= 50, `only ${n} test files under packages/${pkg}`)
    }
    assert.ok(files.some((f) => f.endsWith('scripts/verify-test-assertions.test.mjs')))
})
