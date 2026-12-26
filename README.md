<p align="center">
  <picture>
    <source srcset="assets/lucky-social-preview.webp" type="image/webp" />
    <img src="assets/lucky-social-preview.png" alt="Lucky: Verified Discord Bot" width="720" />
  </picture>
</p>

<p align="center">
  <b>Free Discord music bot. Play from a song name or a Spotify link, let autoplay keep the call going, and get a recap of what your server listened to every Sunday.</b><br>
  <strong>Audio effects, uninterrupted autoplay, 24/7 mode and lyrics included · English, Português and Español · Free to use</strong>
</p>

<p align="center">
  <a href="https://lucky.lucassantana.tech/invite?utm_source=github&utm_medium=readme&utm_campaign=readme-badge"><strong>→ Invite Lucky to Your Server</strong></a> · 
  <a href="https://lucky.lucassantana.tech"><strong>Dashboard</strong></a> · 
  <a href="./docs/architecture/overview.md"><strong>Architecture</strong></a> · 
  <a href="./CHANGELOG.md"><strong>Changelog</strong></a>
</p>

<p align="center">
  <a href="https://github.com/LucasSantana-Dev/Lucky/actions/workflows/ci.yml"><img src="https://github.com/LucasSantana-Dev/Lucky/actions/workflows/ci.yml/badge.svg" alt="CI Status" /></a>
  <a href="https://lucky.lucassantana.tech/invite?utm_source=github&utm_medium=readme&utm_campaign=readme-badge"><img src="https://img.shields.io/badge/Invite-Lucky%20Bot-5865F2?logo=discord&logoColor=white" alt="Invite Lucky" /></a>
  <a href="https://top.gg/bot/962198089161134131"><img src="https://img.shields.io/badge/top.gg-Lucky-FF3366?logo=topdotgg&logoColor=white" alt="Lucky on top.gg" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-24.x-green.svg" alt="Node.js 24" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-5.9-blue.svg" alt="TypeScript 5.9" /></a>
  <a href="https://discord.js.org/"><img src="https://img.shields.io/badge/Discord.js-14-purple.svg" alt="Discord.js 14" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-ISC-yellow.svg" alt="ISC License" /></a>
  <a href="https://github.com/sponsors/LucasSantana-Dev"><img src="https://img.shields.io/badge/GitHub%20Sponsors-Support-EA4AAA?logo=githubsponsors&logoColor=white" alt="Optional support for Lucky on GitHub Sponsors" /></a>
</p>

---

## What is Lucky?

Lucky is a **free Discord music bot** that keeps the call going and remembers what your server plays. It posts a Sunday recap of the week's most-played tracks in the text channel of the server's first play (an admin can turn it off; weeks with fewer than five plays are skipped). Search by name or paste a Spotify link; smart autoplay keeps the queue running from your listening history. Add it in one click. Every feature listed here is free to use.

The code is open source (ISC): a TypeScript monorepo with a React 19 dashboard.

- **Live demo**: [lucky.lucassantana.tech](https://lucky.lucassantana.tech)  
- **Invite to your server**: [Add Lucky now](https://lucky.lucassantana.tech/invite?utm_source=github&utm_medium=readme&utm_campaign=readme-badge)

---

## Features

<p align="center">
  <a href="https://lucky.lucassantana.tech"><img src="assets/screenshots/landing-features.png" alt="What Lucky does: feature overview" width="820" /></a>
  <br /><sub><i>Everything most servers need, in one bot. <a href="https://lucky.lucassantana.tech">See it live</a>.</i></sub>
</p>

### Music Player

<p align="center">
  <img src="assets/lucky-play-demo.gif" alt="Lucky playing a song, queueing another and filling the queue with autoplay" width="510" />
</p>

- **Spotify-first search**: find tracks by name or paste Spotify links
- **Smart autoplay**: Recommendations based on your listening history
- **Queue management**: Shuffle, repeat, clear, skip, pause/resume
- **Session save/restore**: Pick up where you left off
- **Lyrics on-demand**: `/lyrics` for currently playing track
- **Listening stats**: `/artist` and `/album` commands with Spotify integration

### Weekly Recap
- **Weekly post**: from the first play, Lucky posts a recap every Sunday of the week's top tracks and artists (weeks with fewer than five plays are skipped)
- **Per-server**: each guild gets its own listening summary
- **Week over week**: the recap compares the week with the one before (plays up or down, a new top artist, songs new to the top)
- **Admin tools**: `/recap preview` shows the week so far privately, compared with the same days of last week; `/recap status` shows the channel, the next post and anything that would stop it
- **On by default**: the recap starts in the text channel of the server's first play (`/play` or the onboarding **Start Listening** button), skipping channels Lucky cannot post in; `/recap channel #channel` moves it; the button on the recap or `/recap off` stops it, and a later `/play` does not turn it back on (requires Manage Guild)

### Engagement & Community
- **Leveling system**: XP-based progression with role rewards
- **Last.fm integration**: Scrobble and share your listening activity
- **Social commands**: Hug, pat, kiss, dance, bonk, wave
- **Twitch notifications**: Stream alerts for your favorite streamers

### Web Dashboard
- **Discord OAuth login**: Permission-based access
- **Guild management**: Control settings and features per server
- **Music controls**: Queue, playback, and playlist management from the web
- **Feature status view**: Global, admin-managed

### Reliability & Monitoring
- **CI/CD**: Every PR runs lint, build, the full test suite, and SonarCloud gates
- **Auto-rollback**: A deploy that fails its health checks reverts to the last good build
- **Sentry monitoring**: Real-time error tracking and telemetry
- **Security scanning**: Trivy container scans on every Docker publish
- **Dependency management**: Dependabot with auto-merge for patches

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Bot** | Discord.js 14, Discord Player 7, TypeScript 5.9 |
| **Backend** | Express 5, REST API, Node.js 24 |
| **Frontend** | React 19, Vite, Tailwind 4, shadcn/ui |
| **Database** | PostgreSQL, Prisma ORM |
| **Cache** | Redis |
| **DevOps** | Docker, Docker Compose, Cloudflare Tunnel |
| **Testing** | Jest + Vitest unit/integration, Playwright e2e |
| **Quality** | SonarCloud, Trivy, Dependabot, ESLint |

---

## Running your own copy

Lucky is meant to be added from the invite link above. Running your own copy is possible but **unsupported**: no help with setup, hosting or upgrades.

### Prerequisites

- **Node.js 24+** (or Docker)
- **PostgreSQL** and **Redis**
- **FFmpeg** (for audio processing)
- **Discord Bot Token** ([create one](https://discord.com/developers/applications))
- **Spotify API credentials** (optional, for advanced features)

### Docker (Recommended)

One command gets you running:

```bash
git clone https://github.com/LucasSantana-Dev/Lucky.git
cd Lucky

# Configure environment
cp .env.example .env

# Generate the in-container Postgres password (must be URL-safe: it goes
# straight into a postgres:// URL). Compose refuses to start without it.
echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" >> .env

# Edit .env to fill in:
#   - DISCORD_TOKEN (from Discord Developer Portal)
#   - CLIENT_ID (your bot's client ID)
#   - DATABASE_URL (postgres://...)
#   - REDIS_HOST, REDIS_PORT, REDIS_PASSWORD, REDIS_DB (defaults work for the bundled Redis container)

# Start everything. docker-compose.yml has no default image tag (a bare run
# fails instead of silently using a stale :latest on a server). This snippet
# opts into :latest and saves it to .env so later compose commands work too:
echo "IMAGE_TAG=latest" >> .env
docker compose up -d

# Watch the bot come online
docker compose logs -f bot
```

Postgres, Redis, bot, backend, frontend, and Nginx all run together.

### Local Development

```bash
# Install dependencies
# YOUTUBE_DL_SKIP_DOWNLOAD=1 skips youtube-dl-exec's postinstall binary
# download (yt-dlp is already provided by system/Docker tooling) — without
# it, plain `npm install` hits the GitHub-API rate limit issue from #874/#1827.
YOUTUBE_DL_SKIP_DOWNLOAD=1 npm install

# Set up database
npm run db:migrate

# Start the bot with hot reload
npm run dev:bot

# In another terminal, start the backend
npm run dev:backend

# And the React dashboard (localhost:5173)
npm run dev:frontend
```

### Configuration

See [`.env.example`](.env.example) for all options. Key settings:

```bash
# Discord
DISCORD_TOKEN=your_bot_token_here
CLIENT_ID=your_client_id

# Database
DATABASE_URL=postgres://user:pass@localhost:5432/lucky
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0

# Spotify (optional)
SPOTIFY_CLIENT_ID=...
SPOTIFY_CLIENT_SECRET=...

# Sentry (monitoring, optional)
SENTRY_DSN=...
```

---

## Commands

### Music
| Command | Purpose |
|---------|---------|
| `/play` | Play a song, playlist, or search query |
| `/pause` | Toggle pause/resume |
| `/skip` | Skip to next track |
| `/stop` | Stop and clear queue |
| `/queue` | View current queue |
| `/shuffle` | Randomize queue order |
| `/removedupes` | Remove repeated songs from the queue |
| `/forward [seconds]` / `/rewind [seconds]` | Jump ahead or back in the current song (1 to 600 seconds, 10 by default) |
| `/repeat` | Toggle repeat modes (off / track / queue) |
| `/lyrics` | Show lyrics for current track |
| `/autoplay` | Turn smart recommendations on or off and tune them |
| `/songinfo` | Details on current track |
| `/history` | Your recently played tracks |
| `/like` | Save the playing song to your liked songs |
| `/liked play` / `list` / `remove` | Play, see or edit your liked songs, in any server |
| `/session` | Save/load playback sessions |
| `/recap channel` / `/recap off` | Enable or disable the Sunday recap post (requires Manage Guild) |
| `/recap preview` / `/recap status` | Privately preview this week's recap so far, or see where it posts and when it goes out next (requires Manage Guild) |

### Engagement
| Command | Purpose |
|---------|---------|
| `/level` | Check your level and XP |
| `/lastfm` | Link and view Last.fm stats |
| `/social hug` `/social pat` `/social kiss` `/social dance` `/social bonk` `/social wave` | Social interactions |

### Integrations
| Command | Purpose |
|---------|---------|
| `/twitch add` | Get stream alerts for a channel |
| `/twitch list` | View your stream subscriptions |

### General
| Command | Purpose |
|---------|---------|
| `/ping` | Check latency |
| `/help` | Command list and syntax |
| `/version` | Current bot version |

---

## Development

### Local Workflows

```bash
# Run all checks before committing (lint + build + test)
npm run verify

# Run all tests
npm run test:all

# Run e2e smoke tests (Playwright)
npm run test:e2e

# Watch mode for active development
npm run dev:bot         # Bot with hot reload
npm run dev:backend     # Backend with hot reload
npm run dev:frontend    # Vite dev server (port 5173)
```

### Code Organization

```
packages/
  shared/    # Shared types, services, Prisma client
  bot/       # Discord.js 14 bot (slash commands, music, autoplay)
  backend/   # Express 5 REST API (auth, guild management)
  frontend/  # React 19 dashboard (Tailwind 4, shadcn/ui)
```

### Commit Conventions

Follow [conventional commits](https://www.conventionalcommits.org/):
- `feat:` New feature
- `fix:` Bug fix
- `docs:` Documentation
- `refactor:` Code restructuring
- `test:` Test additions/fixes
- `chore:` Tooling, dependencies

### Code Quality Standards

- Keep functions **under 50 lines**
- Write **tests before code** (TDD)
- Run `npm run verify` **before opening a PR**
- Aim for **>80% test coverage** on new logic

---

## Documentation

Start at the **[documentation index](docs/README.md)**: every guide, runbook and architecture page is listed there.

### Core Docs
- **[Architecture](docs/architecture/overview.md)**: System design, data flow, API structure
- **[CI/CD Pipeline](docs/operations/ci-cd.md)**: GitHub Actions, testing, deployment
- **[Testing Strategy](docs/guides/testing.md)**: Unit, integration, e2e test patterns
- **[Docker Setup](docs/guides/docker.md)**: Containerization, compose configuration

### Deployment & Operations
- **[Cloudflare Tunnel Setup](docs/guides/cloudflare-tunnel.md)**: Expose without port forwarding
- **[Release Cadence](docs/operations/release-cadence.md)**: Version strategy and process
- **[Environment Variables](.env.example)**: Full configuration reference

### Integrations
- **[Twitch Integration](docs/guides/twitch.md)**: Stream notification setup
- **[Last.fm Integration](docs/guides/lastfm.md)**: Scrobbling configuration

### Architecture Decisions
Every non-trivial technical choice is captured as an **Architecture Decision Record** in [`decisions/`](decisions/). 20+ ADRs cover:
- Music engine architecture
- CI/CD pipeline design
- Database strategy
- Security posture
- Caching and performance

Browse decisions to understand tradeoffs and revisit triggers.

### Admin Panel Setup

The `/admin` panel requires Discord OAuth and developer role:

```bash
# 1. Add your Discord user ID to .env
DEVELOPER_USER_IDS=your_discord_user_id

# 2. Apply database migrations
npx prisma migrate deploy

# 3. Restart the backend (IMAGE_TAG must be set, in .env or exported)
docker compose restart backend

# 4. Sign in via Discord at /admin
```

Multiple admin IDs can be comma-separated: `DEVELOPER_USER_IDS=id1,id2,id3`

---

## Contributing

**Contributions are welcome.** Lucky runs in production and is small enough that a single PR can visibly change how it behaves. Bug fixes, features, docs, and tests are all fair game.

**Where to start**

- [`good first issue`](https://github.com/LucasSantana-Dev/Lucky/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22): self-contained, scoped, and written so you can start without asking anything first.
- [`ready-for-human`](https://github.com/LucasSantana-Dev/Lucky/issues?q=is%3Aissue+is%3Aopen+label%3Aready-for-human): specified and unclaimed, but assumes more repo context.
- Found something broken? Open an issue. A reproduction case is a useful contribution on its own.
- Not sure whether an idea fits? Open an issue before building it and we will figure it out together, rather than after you have spent a weekend on it.

**Making the change**

1. **Fork** the repository
2. **Create a branch**: `feature/cool-thing` or `fix/bug-name`
3. **Follow conventions**: Conventional commits, <50 line functions, tests alongside the change
4. **Run the gate**: `npm run verify` (lint + build + tests)
5. **Open a PR** describing what changed and why

CI runs the same gate on your PR, so a red check tells you what to fix. cubic reviews every PR, SonarCloud checks PRs that change code, and a maintainer can request a Claude review with `/claude-review`; treat their comments as suggestions to weigh.

**What to expect.** This is maintained alongside a full-time job, so review latency varies. Every PR gets read and gets a real answer; if something cannot be merged you will get the reasoning. See [CONTRIBUTING.md](CONTRIBUTING.md) for the repo-specific details that are easy to miss.

---

## Security & Maintenance

- **Automated scanning**: Trivy on every Docker build, Dependabot for dependencies
- **Merge strategy**: Auto-merge for patch updates, manual review for major changes
- **Monitoring**: Sentry for error tracking, custom telemetry in production
- **Incident response**: Incidents are tracked as public GitHub issues, with the root cause and fix written up in the open

---

## License

ISC © [Lucas Santana](https://github.com/LucasSantana-Dev)

---

## Acknowledgments

Inspired by community music bots like Groovy and Rythm. Built on:
- [discord.js](https://discord.js.org/): Discord API library
- [Discord Player](https://discord-player.js.org/): Music playback framework
- [Prisma](https://www.prisma.io/): Type-safe ORM
- [React](https://react.dev/): Frontend framework
- And 200+ open-source dependencies
