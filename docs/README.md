# Lucky documentation

The one index for everything written about Lucky. Every page under `docs/`
is linked from here; `npm run verify:doc-links` fails when one is not, or
when a relative link in any Markdown file points nowhere.

## Where things go

| Folder | What lives there | Add a page when |
| --- | --- | --- |
| [`architecture/`](architecture/README.md) | How the system works: flows, diagrams, package layout | a flow or a component boundary changes |
| [`guides/`](#guides) | How to set up, develop and test, one integration per page | someone has to do it by hand at least once |
| [`operations/`](#operations) | Shipping and running production: CI/CD, releases, monitoring, runbooks | production behaviour or an incident procedure changes |
| [`product/`](#product) | Roadmap, public listings, user-facing channels, data policy | a product or public-facing commitment changes |
| [`design/`](#design) | Brand and identity research behind the root `DESIGN.md` | the visual identity is revisited |
| [`agents/`](#agents) | Conventions coding agents read (issue tracker, labels, domain docs) | an agent workflow convention changes |
| [`../decisions/`](../decisions/README.md) | Architecture Decision Records, one per decision | a choice is hard to undo or someone will ask "why" |

Rules: file names are lowercase with hyphens; a page that only repeats
upstream docs or `git log` does not get written
([why](../decisions/2026-05-15-no-ai-generated-docs-in-tracked-state.md));
ADRs are not edited after the fact, so paths they cite can be older than this
tree (see [moved pages](#moved-pages)).

At the repository root: [README](../README.md),
[CONTRIBUTING](../CONTRIBUTING.md), [SECURITY](../SECURITY.md),
[CHANGELOG](../CHANGELOG.md), [CONTEXT](../CONTEXT.md) (domain glossary) and
[DESIGN](../DESIGN.md) (design contract). Docs that belong to one folder stay
beside its code: [observability stack](../observability/README.md),
[secrets](../secrets/README.md),
[frontend design log](../packages/frontend/DESIGN.md),
[branding guide](../packages/frontend/branding/BRANDING_GUIDE.md),
[translation glossary](../packages/frontend/src/locales/GLOSSARY.md),
[e2e tests](../packages/frontend/tests/e2e/README.md).

## Architecture

- [Architecture flows](architecture/README.md): system context and the map of flow pages
- [Overview](architecture/overview.md): package structure, where to add code, command loading, data layer
- [Bot runtime](architecture/bot-runtime.md)
- [Music pipeline](architecture/music-pipeline.md)
- [Web panel](architecture/web-panel.md)
- [Infra and delivery](architecture/infra-and-delivery.md)
- [Deploy handover](architecture/deploy-handover.md)

## Guides

Development:

- [Testing](guides/testing.md): strategy and how to run the suites
- [Docker](guides/docker.md): compose files and local runs
- [Staging](guides/staging.md): checking a branch on the homelab mirror
- [Database migrations](guides/database-migrations.md): Prisma on the homelab database
- [Logging](guides/logging.md): shared log helpers and the Sentry footgun
- [Dependencies](guides/dependencies.md): what is used where and how to keep it healthy
- [Code review tools](guides/code-review-tools.md): which bots review a PR and when it can merge

Setup and integrations:

- [Web panel setup](guides/web-panel-setup.md)
- [Discord OAuth](guides/discord-oauth.md)
- [Cloudflare Tunnel](guides/cloudflare-tunnel.md)
- [Infisical](guides/infisical.md)
- [Last.fm](guides/lastfm.md)
- [Twitch](guides/twitch.md)

## Operations

- [CI/CD](operations/ci-cd.md)
- [Release cadence](operations/release-cadence.md)
- [Observability](operations/observability.md): reading the Grafana panels (pt-BR)
- [Sentry](operations/sentry.md): grouping, release markers and heartbeat

Runbooks:

- [Hotfix](operations/runbooks/hotfix.md)
- [Bot deploy handover](architecture/deploy-handover.md#runbook-verify-roll-back-disable): verify in Sentry, roll back, disable
- [Auth smoke test](operations/runbooks/auth-smoke.md)
- [Encryption at rest](operations/runbooks/encryption-at-rest.md)

## Product

- [Roadmap](product/roadmap.md)
- [top.gg listing](product/top-gg-listing.md)
- [Updates channel](product/updates-channel.md)
- [Data retention](product/data-retention.md)

## Design

- [Identity brief](design/identity-brief.md)

## Agents

- [Domain docs](agents/domain.md)
- [Issue tracker](agents/issue-tracker.md)
- [Triage labels](agents/triage-labels.md)

## Moved pages

December 2026 reorganisation. Old path on the left, as older ADRs and
commits cite it.

| Was | Now |
| --- | --- |
| `docs/ARCHITECTURE.md` | [architecture/overview.md](architecture/overview.md) |
| `docs/TESTING.md`, `DOCKER.md`, `STAGING.md`, `logging.md` | [guides/](#guides) |
| `docs/PRISMA_MIGRATION_GUIDE.md` | [guides/database-migrations.md](guides/database-migrations.md) |
| `docs/DEPENDENCIES.md`, `review-tools.md` | [guides/dependencies.md](guides/dependencies.md), [guides/code-review-tools.md](guides/code-review-tools.md) |
| `docs/*_SETUP.md`, `INFISICAL.md` | [guides/](#guides) |
| `docs/CI_CD.md`, `RELEASE_CADENCE.md`, `observability.md` | [operations/](#operations) |
| `docs/sentry-monitoring.md`, `monitoring/README.md` | [operations/sentry.md](operations/sentry.md) |
| `docs/runbooks/*`, `docs/AUTH_SMOKE_RUNBOOK.md` | [operations/runbooks/](#operations) |
| `docs/roadmap.md`, `TOP_GG_SUBMISSION.md`, `UPDATES_CHANNEL.md`, `DATA_RETENTION.md` | [product/](#product) |

Removed as obsolete (still in git history): `docs/FRONTEND.md` (most files it
named no longer exist; see [web panel](architecture/web-panel.md)),
`docs/music-youtube-fallback.md` (see [music pipeline](architecture/music-pipeline.md)),
`docs/MCP_SETUP.md` (personal editor config), `docs/DEPENDENCY_UPDATES.md`
(finished plan), `packages/frontend/branding/DESIGN_SYSTEM.md` (pre-Edo theme,
replaced by the root `DESIGN.md`), `packages/frontend/BUNDLE_ANALYSIS.md`
(stale baseline nothing read) and the empty `monitoring/` folder (replaced by
`observability/`).
