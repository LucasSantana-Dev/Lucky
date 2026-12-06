# CI/CD Pipeline

This document describes the continuous integration and deployment setup for Lucky.

## Overview

- **CI**: Runs on every push and pull request to `main` and `develop`. Two jobs: **Quality Gates** (lint, type-check, build, unit/integration tests, coverage, security audit) and **E2E** (Playwright tests for the frontend), with E2E depending on Quality Gates.
- **CD**: Deploy workflow runs on push to `main` (and manual trigger). It calls a protected homelab webhook that performs pull/build/restart.

## External contributors

Two workflows keep fork PRs moving without manual babysitting:

- **External PR Notify** (`external-pr-notify.yml`): posts a Discord alert to
  `DISCORD_DEPLOY_ALERT_WEBHOOK` when an external author opens/reopens/marks a PR
  ready, plus a daily digest (12:07 UTC) of all open external PRs. Runs on
  `pull_request_target` / `schedule`, reads PR metadata only, never checks out code.
- **Fork CI Auto-Approve** (`fork-ci-autoapprove.yml`): the repo requires
  maintainer approval for outside-contributor runs (GitHub policy, no API to
  change). This workflow auto-approves pending runs when the author is a returning
  contributor (`CONTRIBUTOR` association or better) or is listed in the repo
  variable `CI_AUTO_APPROVE_AUTHORS` (comma-separated logins; edit with
  `gh variable set CI_AUTO_APPROVE_AUTHORS --body "login1,login2"`). True
  first-timers get a PR comment and the Discord ping brings a maintainer in to
  approve manually. Approved runs still execute under `pull_request` semantics
  (no secrets, read-only token).

Safety rule for both: never add a `checkout` step or any step that executes
PR code to a `pull_request_target` workflow.

**Claude Review** (`claude-review.yml`) runs on every non-draft PR when it is
opened, reopened or marked ready for review, through `anthropics/claude-code-action`
with `CLAUDE_CODE_OAUTH_TOKEN` (Claude subscription). Pushes do not re-run it;
comment `/claude-review` on the PR (write access required) for a new pass. Fork
and bot-authored PRs are skipped because the job holds the credential. It
replaced cubic (2026-12-06), which hit its review limit, and before that
PR-Agent (2026-10-07).

## Lock file

The root `package-lock.json` must be committed. CI uses `cache: 'npm'` and `npm ci`, which require it. Do not add it to `.gitignore`.

## Pre-commit hooks (Husky)

Before each commit the following run automatically:

1. **lint-staged**: ESLint (with autofix), Prettier, and Secretlint on staged files. Secretlint scans for credentials (AWS/GCP/GitHub tokens, private keys, etc.); commit is blocked if a secret is detected.
   ESLint runs with `--report-unused-disable-directives-severity off`: from the repo root the root config's `src/**/*.ts` globs do not match, so a directive such as `eslint-disable-next-line no-console` looks unused there and `--fix` used to delete it, while the per-package lint in CI still required it (#2366). Unused directives are reported by the per-package lint instead.
2. **audit:critical**: `npm audit --audit-level=critical` — commit is blocked only if critical vulnerabilities exist. High-severity issues are still reported in CI (Quality Gates).

**Commit message**: The `commit-msg` hook runs Commitlint (Angular conventional commits). Subject must use a valid type (`feat`, `fix`, `docs`, etc.), lower-case, no trailing period, max 72 characters.

To bypass hooks (use sparingly): `git commit --no-verify`.

## CI jobs

`ci.yml` (CI/CD Pipeline) runs on push/PR/merge_group to `main` and `release/**`:

1. **build-shared**: install, Prisma generate, build `packages/shared`, upload the `shared-build` artifact (1-day retention) that downstream jobs reuse.
2. **checks**: lint (all four workspaces), shared-exports verification, type check, docs coverage, full build, and the path-portability guard (`scripts/check-path-portability.sh`).
3. **test-shared / test-backend / test-bot / test-frontend**: per-package Jest/Vitest with coverage artifacts. `test-bot` also runs the music incident regression and the discord-player major-pin guard (installed major must not exceed the pinned major).
4. **test-youtube-smoke**: advisory, only on dependabot/renovate PRs whose title names a YouTube-adjacent package.
5. **docker-build**: matrix (bot/backend/frontend/nginx) building images with gha cache, plus a require-time check of the bot's native modules (opus, Prisma engines). The build invocation lives in the composite action `.github/actions/docker-build-service` (initial attempt + one retry).
6. **madge / packages/bot**: circular-dependency gate for the bot package (required check; name kept verbatim for the branch ruleset).
7. **Quality Gates**: aggregator job asserting all of the above succeeded (required check).
8. **SonarCloud Scan**: quality gate on PRs (blocking, one retry for transient scanner-download 403s), informational on push.
9. **Security**: `npm audit --audit-level high` + Secretlint (blocking). GitGuardian (app) and Socket (app) cover PR-level secrets and supply chain outside the workflow.

Other PR gates live in their own workflows: **Migration Gate** (applies the full Prisma chain on Postgres 18; required), **Destructive Interaction Gate** (required), **Mutation Testing** (matrix over shared/backend/bot, path-filtered), **Bundle Size** (`size-limit` hard budget), **PR Labels** (path + size labels, fork-safe), **Review Tools** (danger), **Claude Review** (AI review).

### E2E (Playwright)

Runs after Quality Gates succeed:

1. Checkout, Node 24, `npm ci`.
2. Install Playwright Chromium: `cd packages/frontend && npx playwright install --with-deps chromium`.
3. Run E2E: `npm run test:e2e` (starts frontend dev server and runs Playwright tests).

## Deployment

The deploy workflow (`.github/workflows/deploy.yml`) runs on `release: published`
and on manual dispatch (with optional `rollback_sha`). Its inline logic lives in
`scripts/deploy/` (`derive-webhook-origin.sh`, `trigger-deploy-webhook.sh`,
`wait-homelab-status.sh`, `oauth-smoke.sh`), so the webhook, polling, and smoke
behavior can be tested locally with bash/shellcheck. It:

1. Validates `DEPLOY_WEBHOOK_SECRET` and `DEPLOY_WEBHOOK_URL`.
2. Normalizes deploy webhook candidates from `DEPLOY_WEBHOOK_URL` (URL-parse +
   canonical `/webhook/deploy`) and de-duplicates retries.
3. Sends a signed POST request with retry/backoff across normalized candidates.
4. Verifies OAuth auth-config contract health with retry and classifies failures
   as `upstream unavailable (5xx)` vs `contract invalid/unready (200 + bad body)`.
5. Verifies OAuth redirect contract (`/api/auth/discord` 302 redirect shape).
6. Fails the job with a triage-ready summary when readiness never converges.

Required GitHub secrets: `DEPLOY_WEBHOOK_SECRET`, `DEPLOY_WEBHOOK_URL`.

`DEPLOY_WEBHOOK_URL` should point to the webhook route exposed by nginx:

```text
https://<your-domain>/webhook/deploy
```

If the configured URL is missing the deploy path, the workflow appends
`/webhook/deploy` as a canonical retry candidate. Candidate generation is
de-duplicated, so it will never retry with malformed paths such as
`/webhook/deploy/webhook/deploy`.

Deploy webhook runtime (`scripts/deploy.sh`) now blocks rollout before restarting
services unless all database preconditions pass:

1. `prisma migrate deploy`
2. `prisma migrate status`
   (both through `node_modules/.bin/prisma`: the runtime images ship no npm/npx)
3. required relation guard
   (`guild_role_grants`, `guild_automation_manifests`,
   `guild_automation_runs`, `guild_automation_drifts`)

If any pre-rollout DB guard fails, deploy exits immediately with a classified
migration/schema error and runtime services are not restarted.

The bot is not recreated while people are listening (#2872). When a deploy
needs a new bot and its `lucky_bot_active_listener_sessions` gauge is above 0,
everything else rolls out and the running bot stays up; a detached watcher
(`scripts/deploy/bot-drain.sh`, log in `/tmp/lucky-bot-drain.log` of the
webhook container) recreates it once no active listener session remains (a
session counts while a track plays or is paused with a non-bot member in its
channel). The wait is capped at 4 hours from the first deferral
(`BOT_DRAIN_TIMEOUT_SECONDS`), after which the bot is recreated anyway.
While it waits, the bot holds each session at its next song start (SIGUSR2),
so the swap usually lands between songs.

Since #3579 and #3580 a bot that reports `lucky_bot_handover_supported 1` is
not recreated in place: a second replica boots on the new image as a standby
(logged in, Player loaded), the old bot is stopped (it saves the sessions and
releases the Redis lease `lucky:bot:active:<CLIENT_ID>` last), and the standby
takes over on SIGWINCH and restores the sessions. For such a bot the wait
follows the swap priority rule instead of the listener count: a server in its
first session defers the swap up to 45 min, a protected session holds the old
bot until its track is about to end (up to 30 min), everything else swaps at
once.

Since #3616 (effective from the deploy after release 2.105.0), once the
standby is ready and the old bot reports
`lucky_bot_guild_handover_supported 1`, the deploy sends the old bot
SIGWINCH instead of stopping it. The old bot moves each server to the
standby at that server's next track boundary: it saves the snapshot, leaves
the call, then publishes the guild id on `lucky:handover:guild:<CLIENT_ID>`
for the standby to restore. The deploy polls
`lucky_bot_guild_handover_pending` every 3 s for up to 480 s, then stops the
old bot and wakes the standby. If the old bot never enters or leaves that
mode (`-1`), the deploy takes the classic path above; if it does not stop, it
gets `docker restart -t 30` so it plays the moved servers again. A schema
change and `force_bot_restart` skip the wait. Set
`BOT_GUILD_HANDOVER_ENABLED=false` to turn off only the per-server move, or
`BOT_HANDOVER_ENABLED=false` in the webhook environment to go back to the
in-place recreate. Diagrams, knobs and the runbook (verify in Sentry,
roll back, disable):
[architecture/deploy-handover.md](../architecture/deploy-handover.md).

The bot is recreated right away, without waiting, when nobody is listening,
when the Prisma schema changed since the running bot's commit, when the
running bot is not healthy, when the gauge cannot be read (a bot older than
the gauge, or `-1`), on a rollback, and on a manual run with
`force_bot_restart`. A rollback and `force_bot_restart` also skip the swap
priority waits; with a bot that hands over they still go through the
standby.

### Deploy secrets (how to add)

Add these repository secrets in **Settings → Secrets and variables → Actions**:

| Secret                   | Description                                                          |
| ------------------------ | -------------------------------------------------------------------- |
| `DEPLOY_WEBHOOK_SECRET`  | Shared secret validated by `scripts/deploy.sh`                       |
| `DEPLOY_WEBHOOK_URL`     | Public deploy endpoint (`https://<domain>/webhook/deploy`)           |
| `DISCORD_DEPLOY_WEBHOOK` | Optional Discord webhook URL for deploy start/success/failure embeds |

#### One-time setup via GitHub CLI

From the repo root, with [GitHub CLI](https://cli.github.com/) installed and authenticated (`gh auth login`):

```bash
gh secret set DEPLOY_WEBHOOK_SECRET --body "your-random-secret"
gh secret set DEPLOY_WEBHOOK_URL --body "https://lucky.lucassantana.tech/webhook/deploy"
```

#### Discord deploy notifications (optional)

Set `DISCORD_DEPLOY_WEBHOOK` on the homelab host to receive rich Discord embeds for every deploy lifecycle event (started, succeeded, failed, skipped).

1. In your Discord server, go to **Server Settings → Integrations → Webhooks → New Webhook**.
2. Select the channel and copy the webhook URL.
3. On the homelab host, add the variable to `.env` (same directory as `docker-compose.yml`):

```bash
echo 'DISCORD_DEPLOY_WEBHOOK=https://discord.com/api/webhooks/<id>/<token>' >> /home/luk-server/Lucky/.env
```

4. Restart the webhook container to pick up the new variable. Compose refuses
   to run without `IMAGE_TAG` (so a stale `latest` is never picked up by
   accident); on prod use the last good deployed tag:

```bash
export IMAGE_TAG=$(cut -c1-7 .deploy-last-good-sha)
docker compose up -d webhook
```

The `notify()` function in `scripts/deploy.sh` uses this variable and silently skips notifications when it is unset.

#### Manual no-SSH trigger from local machine

```bash
./scripts/deploy-remote.sh main
# or
npm run deploy:homelab
```

This dispatches `Deploy to Homelab`, waits for completion, and prints failed logs.

### Deploy webhook 405 troubleshooting

If `Deploy to Homelab` fails with `405 Not Allowed`:

1. Validate endpoint from your machine:
   `curl -i -X POST https://<domain>/webhook/deploy`
2. If the response is frontend HTML, your running nginx image does not include webhook routing yet.
3. Run one bootstrap deploy on the homelab host to update nginx/webhook services:
   `docker compose up -d --remove-orphans nginx webhook`
4. Re-run `npm run deploy:homelab`.

After this bootstrap, future deploys run without SSH through GitHub Actions.

### Deploy webhook DNS troubleshooting

If deploy fails with curl exit code `6` (Could not resolve host):

1. Confirm `DEPLOY_WEBHOOK_URL` points to an existing DNS host (Lucky):
    - `gh secret set DEPLOY_WEBHOOK_URL --body "https://lucky.lucassantana.tech/webhook/deploy"`
2. Ensure Cloudflare DNS has `lucky.lucassantana.tech` published to the active tunnel.
3. Verify from any machine:
    - `curl -i -X POST https://lucky.lucassantana.tech/webhook/deploy`
4. Re-run:
    - `npm run deploy:homelab`

### Deploy webhook stability troubleshooting

If deploy trigger fails with `502` and nginx logs show `host not found in
upstream "webhook"` (the commands below need `IMAGE_TAG` exported as in the
previous step):

1. Confirm webhook container is running:
    - `docker compose ps webhook`
2. Confirm service discovery from nginx:
    - `docker exec lucky-nginx getent hosts webhook backend frontend`
3. Restart only webhook if needed:
    - `docker compose up -d webhook`
4. Check recent logs:
    - `docker compose logs --tail=200 --no-color webhook nginx`

To reduce recurrence, deploy rollout now restarts target services with
`--no-deps`, and nginx no longer depends on webhook service startup.
Webhook-side readiness checks use `curl` when available and fall back to
BusyBox `wget` otherwise, so the deploy container does not require a separate
`curl` install to validate `/api/health` and `/api/health/auth-config`.

### Cloudflared config directory

Set `CLOUDFLARED_CONFIG_DIR` explicitly on the deploy host so tunnel restarts do
not depend on shell `$HOME` resolution.

Recommended production value:

```bash
CLOUDFLARED_CONFIG_DIR=/home/luk-server/.cloudflared
```

Required files in that directory:

- `config-lucky.yml`
- tunnel credentials JSON referenced by `credentials-file` inside
  `config-lucky.yml`

Quick validation commands on host:

```bash
ls -la "$CLOUDFLARED_CONFIG_DIR"
test -f "$CLOUDFLARED_CONFIG_DIR/config-lucky.yml"
awk -F': ' '/^credentials-file:/ {print $2}' "$CLOUDFLARED_CONFIG_DIR/config-lucky.yml"
```

If deploy context differs from login shell context, this explicit variable
prevents mount drift between paths like `/home/<user>/.cloudflared` and
`/root/.cloudflared`.

### Deploy smoke `502` troubleshooting

If `Auth config smoke check` times out with repeated `HTTP 502`:

1. Treat this as upstream backend/nginx availability, not OAuth contract shape.
2. Trigger deploy again with:
    - `npm run deploy:homelab`
3. Inspect run logs for:
    - `upstream unavailable` counters in `Auth config smoke summary`
    - deploy-side service/log diagnostics from `scripts/deploy.sh`
4. Confirm public probes recover:
    - `https://lucky-api.lucassantana.tech/api/health` -> `200`
    - `https://lucky-api.lucassantana.tech/api/health/auth-config` -> `200`
    - `https://lucky.lucassantana.tech/api/auth/discord` -> `302`

**Recommendation**: Configure branch protection for `main` so that the CI workflow must pass before merge. Deploy then runs only when CI has already succeeded.

### Deploy smoke 502 troubleshooting (backend crash-loop)

If deploy webhook succeeds but smoke checks keep returning `502` on
`/api/health/auth-config`, run:

```bash
./scripts/homelab-diagnostics.sh server-do-luk
```

The diagnostics output is sanitized and includes:

1. Lucky container status
2. `lucky-backend` log tail
3. Local/public auth health checks
4. Public OAuth redirect check

If backend logs show:

```text
ERR_PACKAGE_PATH_NOT_EXPORTED
```

you likely have a package export-map mismatch between `@lucky/shared` and a
deep backend import path. Ship a hotfix that updates `packages/shared` exports
and verify with:

```bash
npm run build:shared
npm run verify:shared-exports
```

## Local parity

To mimic CI locally:

```bash
npm ci
npm run lint
npm run type:check
npm run build
npm run test:ci
npm run test:coverage
npm run audit:high
```

For E2E (from repo root, with frontend deps and Playwright browsers installed):

```bash
cd packages/frontend && npx playwright install --with-deps chromium && cd ../..
npm run test:e2e
```

See [testing.md](../guides/testing.md) for detailed test commands and structure.
