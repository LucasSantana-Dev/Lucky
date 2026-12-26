# Architecture flows

How Lucky works end to end, one document per flow, each with mermaid
diagrams and the files that implement it. Written for people and for coding
agents: every page opens with a TL;DR, names real paths, and marks work that
is not merged yet as **PLANNED**.

**Status:** each page names the `main` commit it describes in its own
`Status` line (2026-12-06: `e0a415a`, deploy pages `ead7772`). Package
layout, conventions and command loading stay in
[overview.md](overview.md); vocabulary (Guild, Member, Session,
Recap) in [CONTEXT.md](../../CONTEXT.md); decisions in
[decisions/](../../decisions/).

## System context

```mermaid
flowchart LR
    subgraph users [People]
        DU[Discord users in voice and chat]
        WU[Panel users in a browser]
    end
    subgraph lucky [Lucky on the home server]
        BOT[bot: gateway, voice, Player, schedulers]
        BE[backend: Express API, OAuth, webhooks]
        FE[frontend: React panel]
        RN[render: Rust image cards]
        PG[(Postgres)]
        RD[(Redis)]
    end
    subgraph ext [External services]
        DC[Discord API and voice]
        SP[Spotify metadata]
        YT[YouTube via yt-dlp and youtubei]
        SC[SoundCloud]
        LF[Last.fm]
        DZ[Deezer]
        TG[top.gg]
        TW[Twitch EventSub]
    end
    DU <--> DC
    DC <--> BOT
    WU --> FE
    FE --> BE
    BE <-- "music:command, music:state" --> RD
    RD <--> BOT
    BOT --> PG
    BE --> PG
    BOT --> RN
    BE --> RN
    BOT --> SP & YT & SC & LF & DZ & TW
    TG -- vote webhook --> BE
```

## Pages

| Page | Read it for |
| --- | --- |
| [bot-runtime.md](bot-runtime.md) | Bot startup order, interaction routing and gates, shutdown, schedulers, folder boundaries. |
| [music-pipeline.md](music-pipeline.md) | `/play` resolution, the Spotify to YouTube/SoundCloud Bridge, track lifecycle, autoplay, external API guards. |
| [web-panel.md](web-panel.md) | Backend middleware and routes, Discord login, guild access, invite attribution, panel to bot control over Redis and SSE, render sidecar. |
| [infra-and-delivery.md](infra-and-delivery.md) | Compose services, ingress, CI, release and deploy pipeline, Prisma domains, Redis keys, observability. |
| [deploy-handover.md](deploy-handover.md) | Deploy without a pause: standby handover over a Redis lease, swap priority rule, SIGUSR2 fallback, snapshot freeze and restore, per-guild handover at each server's track end, runbook. |
| [database.md](database.md) | Every table by domain with writer, size, purge rule and retention; indexes, conventions, known gaps, how to query production. |

## Questions this folder answers

| Question | Where |
| --- | --- |
| What runs before the bot logs in, and what waits for `clientReady`? | [bot-runtime.md#startup](bot-runtime.md#startup) |
| Where do I add a slash command or a button handler? | [bot-runtime.md#layer-boundaries](bot-runtime.md#layer-boundaries) |
| Why did a command get refused before running? | [bot-runtime.md#interaction-routing](bot-runtime.md#interaction-routing) |
| How does a Spotify link end up as audio? | [music-pipeline.md#stream-resolution-the-bridge](music-pipeline.md#stream-resolution-the-bridge) |
| Why did `/play` say nothing was found? | [music-pipeline.md#play-request](music-pipeline.md#play-request) |
| Why did autoplay pick this song? | [music-pipeline.md#autoplay](music-pipeline.md#autoplay) |
| What happens when Spotify returns 429? | [music-pipeline.md#external-services-and-their-guards](music-pipeline.md#external-services-and-their-guards) |
| How does the panel skip a track in a Discord call? | [web-panel.md#live-music-control](web-panel.md#live-music-control) |
| How is a panel request authorized for a Guild? | [web-panel.md#login](web-panel.md#login) |
| How does an invite link map to an OAuth authorization? | [web-panel.md#bot-invite-and-oauth-attribution](web-panel.md#bot-invite-and-oauth-attribution) |
| What happens between merging a PR and the code running? | [infra-and-delivery.md#delivery-pipeline](infra-and-delivery.md#delivery-pipeline) |
| Which table holds X, who writes it, how long it lives? | [database.md#table-dictionary](database.md#table-dictionary) |
| Which Redis key holds X? | [infra-and-delivery.md#redis](infra-and-delivery.md#redis) |
| Where do I look when something breaks in production? | [infra-and-delivery.md#observability](infra-and-delivery.md#observability) |
| Why does a deploy not restart the bot right away? | [deploy-handover.md#flow-1-deploy-decides-how-and-when-the-bot-changes](deploy-handover.md#flow-1-deploy-decides-how-and-when-the-bot-changes) |
| How does the new bot take over from the old one? | [deploy-handover.md#flow-2-standby-handover](deploy-handover.md#flow-2-standby-handover) |
| How does each server move to the new bot at its own track end? | [deploy-handover.md#flow-2b-per-guild-handover](deploy-handover.md#flow-2b-per-guild-handover) |
| Why did a cut track resume at its position? | [deploy-handover.md#flow-4-shutdown-order-on-the-old-bot](deploy-handover.md#flow-4-shutdown-order-on-the-old-bot) |
| Which servers must not hear a deploy? | [deploy-handover.md#flow-3-swap-priority-rule](deploy-handover.md#flow-3-swap-priority-rule) |
| Did the last handover work, and how do I turn it off? | [deploy-handover.md#runbook-verify-roll-back-disable](deploy-handover.md#runbook-verify-roll-back-disable) |

## Keeping these pages true

- Update the page in the same PR as a change to the flow it describes, and
  move the `Status` commit forward.
- Name files and functions, not line numbers.
- Merged behavior is stated plainly; open PRs and decided-but-unbuilt work go
  under a **PLANNED** heading with the PR number.
- Diagrams are mermaid so GitHub renders them and agents can read them as
  text.
