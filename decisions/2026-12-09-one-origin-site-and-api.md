# ADR 2026-12-09: Site and API on one origin, lucky.lucassantana.tech, served by the homelab

**Status:** Accepted (amends the subdomain split assumed by `2026-06-05-csrf-posture.md` and the Pages layer of `2026-06-11-security-headers-placement.md`)
**Deciders:** Lucas Santana

## Context

Production had three hosting layers for one product:

- `lucky.lucassantana.tech`: the SPA on Cloudflare Pages (`deploy-frontend-cf.yml`, `_headers`, `_redirects`), built with `VITE_API_BASE_URL=https://lucky-api.lucassantana.tech/api`.
- `lucky-api.lucassantana.tech`: the real API (panel, login, `/invite`, top.gg votes) through the Cloudflare tunnel and the homelab nginx.
- the homelab nginx also served the same SPA from `lucky-frontend`, on the API host, where nobody used it.

Every header or route change had to land in the right one of three files (the `/invite` fix took three PRs, #1889, #1893, #1895). The browser talked cross-origin to the API, so CORS with credentials and `SameSite=None` cookies were needed. The two CSP copies had already drifted: the nginx copy lacked the Deezer image hosts that `_headers` got in #3654.

## Decision

`lucky.lucassantana.tech` points at the Cloudflare tunnel. The homelab nginx serves the SPA (`lucky-frontend`) and proxies `/api`, `/invite`, `/community` and `/webhooks/` to the backend on that one host. The site calls `/api` on its own origin; no build sets `VITE_API_BASE_URL`.

The frontend image now carries what the Pages build had: the public Sentry DSN, environment and release, with source maps uploaded by `docker-publish.yml` and stripped from the served files.

Transition, in this order:

1. This change ships in a release batch. Nothing moves until the operator switches DNS.
2. The operator adds `lucky.lucassantana.tech` to the tunnel, removes the Pages custom domain, and registers the new OAuth callbacks (Discord, Spotify) and the top.gg webhook URL. `.env` moves `WEBAPP_BACKEND_URL` and `WEBAPP_REDIRECT_URI` to the new host.
3. `lucky-api.lucassantana.tech` stays routed to the same nginx: API paths keep answering (old links, OAuth flows in flight, the top.gg webhook until it is changed); site paths answer 301 to the new host.
4. A follow-up removes `lucky-api` (tunnel hostname, `FIRST_PARTY_DASHBOARD_HOSTS`, docs), `deploy-frontend-cf.yml`, `_headers`, `_redirects`, and the Pages project.

## Consequences

- One CSP (nginx for the SPA, helmet for the API) and one route table. Cross-origin CORS is no longer on the main path; the allowlist stays for the transition.
- The site goes down with the homelab, as the panel and the bot already did. Accepted: the site without the API was a landing page with dead buttons.
- Sessions are host-only cookies, so every user logs in once more after the switch.
- HSTS was set by `_headers` on Pages; behind the tunnel it comes from the Cloudflare zone setting.
- `SameSite=None` on the session cookie is no longer needed for the dashboard; tightening it is a separate change.

## Revisit when

Lucky leaves the homelab, or the site needs to stay up while the homelab is down (then a static host in front, with `/api` proxied, keeps the single origin).
