// Sentry -> Discord relay for the "Lucky fora do ar (uptime)" alert.
//
// Sentry's own Discord integration needs a paid plan, so a Sentry internal
// integration posts its webhook here and this Worker forwards a short line to
// a Discord channel webhook. It runs on Cloudflare, not on the homelab, so it
// still works while the homelab (the thing it reports on) is down.
//
// Secrets (wrangler secret put): SENTRY_CLIENT_SECRET (internal integration
// client secret, verifies Sentry-Hook-Signature) and DISCORD_WEBHOOK_URL.

const encoder = new TextEncoder()

export async function verifySignature(rawBody, signature, secret) {
    if (!signature || !secret) return false
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
    )
    const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody))
    const digest = [...new Uint8Array(mac)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    if (digest.length !== signature.length) return false
    let diff = 0
    for (let i = 0; i < digest.length; i++) {
        diff |= digest.charCodeAt(i) ^ signature.charCodeAt(i)
    }
    return diff === 0
}

// Returns the Discord text for a Sentry webhook, or null to ignore it.
export function formatMessage(resource, payload) {
    const data = payload?.data ?? {}
    if (resource === 'event_alert') {
        const event = data.event ?? {}
        const rule = data.triggered_rule ?? 'alerta'
        const title = event.title ?? 'evento sem título'
        const url = event.web_url ?? event.url ?? ''
        return `🚨 **${rule}**: ${title}${url ? `\n${url}` : ''}`
    }
    if (resource === 'issue') {
        const issue = data.issue ?? {}
        const title = issue.title ?? 'issue'
        const url = issue.web_url ?? issue.permalink ?? ''
        const label =
            payload.action === 'resolved'
                ? '✅ Voltou'
                : payload.action === 'created'
                  ? '🚨 Novo'
                  : null
        if (!label) return null
        return `${label}: ${title}${url ? `\n${url}` : ''}`
    }
    return null
}

export default {
    async fetch(request, env) {
        if (request.method !== 'POST') {
            return new Response('method not allowed', { status: 405 })
        }
        const rawBody = await request.text()
        const ok = await verifySignature(
            rawBody,
            request.headers.get('sentry-hook-signature'),
            env.SENTRY_CLIENT_SECRET,
        )
        if (!ok) return new Response('bad signature', { status: 401 })

        let payload
        try {
            payload = JSON.parse(rawBody)
        } catch {
            return new Response('bad json', { status: 400 })
        }
        const content = formatMessage(
            request.headers.get('sentry-hook-resource'),
            payload,
        )
        if (!content) return new Response(null, { status: 204 })

        const res = await fetch(env.DISCORD_WEBHOOK_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                content: content.slice(0, 1900),
                allowed_mentions: { parse: [] },
            }),
        })
        // Sentry retries on 5xx; a Discord failure should be retried.
        if (!res.ok) return new Response('discord failed', { status: 502 })
        return new Response(null, { status: 204 })
    },
}
