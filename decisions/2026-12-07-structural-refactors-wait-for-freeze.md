# ADR 2026-12-07: Structural refactors wait until after the 17/01 freeze; only two small items go before it

**Status:** Accepted
**Deciders:** Lucas Santana

## Context

The architecture audit of 2026-12-07 (main e27fbb6) mapped imports, dead code and shallow modules across bot, backend, shared and frontend. The import graph is healthy for its size: two small cycles, both inside the server-management services that `MANAGEMENT_SUITE` is retiring, and little dead code.

It found one real bug: the Stop button and the web panel Stop did not mark the stop as intentional nor delete the session snapshot, so the watchdog restored the "orphan" session 30 to 90 s later. Fixed in #3645.

It also found nine refactor candidates. A critic pass that checked each claim in the code rated most of them low value right now: the roadmap freezes code from 29/12 to 17/01, and the management suite removal after 17/01 shrinks several of them on its own.

## Decision

Before 29/12, only:

1. The Stop fix (#3645, done).
2. Type the panel to bot command protocol in shared: a payload map keyed by `MusicCommandType`, so `MusicCommand.data` stops being `Record<string, unknown>`. Type-only, no runtime change.
3. Optional, only if 1 and 2 land by about 20/12: one `endSession(queue, reason)` that owns which teardown steps each end reason runs, with a table-driven test.

After 17/01, and only with fresh evidence: one music-control core for slash command, button and panel; a button registry instead of the two if-chains in `handlers/eventHandler.ts`; narrower imports from `@lucky/shared/utils` (the exports policy already recommends deep imports, so new code should not add barrel imports); shared response types for the frontend; merging the duplicated track-suggestion and Deezer code; a single guild-ownership module for the deploy handover; a per-guild state store with disposal.

## Consequences

- No large refactor runs during the freeze or the acquisition push; the code stays the one the deploy handover was tested on.
- Glossary gaps found by the audit (Recap, Bridge, Taste, Handover, and "Session" used in three senses) are fixed in CONTEXT.md alongside related work, not in a separate pass.
- Candidates are not approved by this ADR; each needs its own evidence when picked up.

## Revisit when

17/01/2027 passes and the management suite code is deleted, or a bug traces back to one of the deferred candidates.
