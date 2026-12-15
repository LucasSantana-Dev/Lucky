# Sentry -> Discord relay

Posts the Sentry alert "Lucky fora do ar (uptime)" (and any other alert that
uses this action) to a Discord channel. Sentry's own Discord integration needs
the paid Team plan; this Worker does the same on Cloudflare's free tier and,
because it runs off the homelab, still fires while the homelab is down.

Flow: uptime monitor `lucky.lucassantana.tech/api/health` -> Sentry alert ->
Sentry internal integration (alert rule action) -> this Worker (checks
`Sentry-Hook-Signature`) -> Discord channel webhook.

## Secrets

| Name | Where it comes from |
|---|---|
| `DISCORD_WEBHOOK_URL` | Discord channel > Edit > Integrations > Webhooks > New > Copy URL |
| `SENTRY_CLIENT_SECRET` | Sentry > Settings > Custom Integrations > the relay integration > Client Secret |

Keep both in the local secret store (tokenward) and send them to the Worker
with `wrangler secret put`, so they never pass through a chat or a file.

## Deploy

```sh
cd observability/sentry-discord-relay
npx wrangler deploy                      # prints the workers.dev URL
npx wrangler secret put DISCORD_WEBHOOK_URL
npx wrangler secret put SENTRY_CLIENT_SECRET
```

Then in Sentry: create an internal integration with Webhook URL = the
workers.dev URL and "Alert Rule Action" on (no permissions needed), and add
that integration as an action on the alert.

## Test

`node --test` in this folder (no dependencies).
