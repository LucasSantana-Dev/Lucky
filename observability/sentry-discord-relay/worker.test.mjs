import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import worker, { formatMessage, verifySignature } from './worker.js'

const SECRET = randomBytes(16).toString('hex')
const sign = (body) => createHmac('sha256', SECRET).update(body).digest('hex')

test('verifySignature accepts the HMAC of the raw body and rejects others', async () => {
    const body = '{"a":1}'
    assert.equal(await verifySignature(body, sign(body), SECRET), true)
    assert.equal(await verifySignature(body, sign('{"a":2}'), SECRET), false)
    assert.equal(await verifySignature(body, null, SECRET), false)
    assert.equal(await verifySignature(body, sign(body), undefined), false)
})

test('formatMessage covers alert, issue created/resolved and ignores the rest', () => {
    assert.equal(
        formatMessage('event_alert', {
            data: {
                triggered_rule: 'Lucky fora do ar (uptime)',
                event: { title: 'Downtime detected', web_url: 'https://s/1' },
            },
        }),
        '🚨 **Lucky fora do ar (uptime)**: Downtime detected\nhttps://s/1',
    )
    assert.equal(
        formatMessage('issue', {
            action: 'resolved',
            data: { issue: { title: 'Down' } },
        }),
        '✅ Voltou: Down',
    )
    assert.equal(
        formatMessage('issue', { action: 'assigned', data: { issue: {} } }),
        null,
    )
    assert.equal(formatMessage('installation', {}), null)
})

function req(body, headers = {}) {
    return new Request('https://relay.test/', { method: 'POST', body, headers })
}

test('fetch rejects a bad signature and forwards a signed alert', async (t) => {
    const env = {
        SENTRY_CLIENT_SECRET: SECRET,
        DISCORD_WEBHOOK_URL: 'https://discord.test/hook',
    }
    const bad = await worker.fetch(
        req('{}', { 'sentry-hook-signature': 'x' }),
        env,
    )
    assert.equal(bad.status, 401)

    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        calls.push({ url, body: JSON.parse(init.body) })
        return new Response(null, { status: 204 })
    })
    const body = JSON.stringify({
        data: { triggered_rule: 'R', event: { title: 'Downtime detected' } },
    })
    const res = await worker.fetch(
        req(body, {
            'sentry-hook-signature': sign(body),
            'sentry-hook-resource': 'event_alert',
        }),
        env,
    )
    assert.equal(res.status, 204)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'https://discord.test/hook')
    assert.equal(calls[0].body.content, '🚨 **R**: Downtime detected')
    assert.deepEqual(calls[0].body.allowed_mentions, { parse: [] })
})

test('fetch answers 502 when Discord fails so Sentry retries', async (t) => {
    const env = {
        SENTRY_CLIENT_SECRET: SECRET,
        DISCORD_WEBHOOK_URL: 'https://discord.test/hook',
    }
    t.mock.method(
        globalThis,
        'fetch',
        async () => new Response('no', { status: 500 }),
    )
    const body = JSON.stringify({ data: { event: { title: 'x' } } })
    const res = await worker.fetch(
        req(body, {
            'sentry-hook-signature': sign(body),
            'sentry-hook-resource': 'event_alert',
        }),
        env,
    )
    assert.equal(res.status, 502)
})
