# ADR 2026-12-22: Bound startup and handover restores together

**Status:** Accepted

## Context

On December 20, empty voice channels competed with a listener during handover
(#3823). Delaying empty channels by 45 seconds protected the first start but
let them all rejoin together later. The startup sweep limited itself to three
Guilds. Independent handover messages bypassed that limit.

On December 22 at 17:10:46 UTC, five snapshot deadlines fired together.
At 17:10:57 UTC, the event loop monitor recorded a peak lag of 7.537 seconds.
Audio telemetry also showed an 8,449 ms gap during the incident. The working
set reached 1,416 of 1,536 MiB. Swap grew by 137 MiB and the host recorded
7,192 major page faults across 48 seconds. These events are correlated.
The evidence does not establish which work caused the stall.

## Decision

Admit up to three Guilds per process across startup, handover and take-back
before Queue creation. Connecting can trigger another restore. Give waiting
listeners priority and allow only one empty 24/7 channel at a time. Check
current voice membership whenever a slot opens. Promote channels that gained
listeners, move newly empty 24/7 channels behind listeners and skip other
empty channels. Bound snapshot reads separately so empty channels cannot
block discovery of listeners. Keep the 45-second delay and check for a user
stop after waiting.

## Consequences

Empty channels can take longer to return. The rest of boot still waits at
most 10 seconds for the sweep. A connection restore can keep running after
its two-second deadline. Hold the slot after the Guild restore returns until
that work settles, with a 30-second grace period matching the snapshot
service's fallback. Cap the entire slot hold at 120 seconds from admission,
including connection and playback. This leaves four snapshot wait windows
for slow work. When either deadline expires, warn and release the slot once.
The original work can still finish later and overlap a new rejoin. Its late
completion cannot free a second slot. Prewarming and ordinary playback
remain independent.

## Revisit when

At the next handover with multiple saved Sessions, compare the first two
minutes against normal playback. Check concurrent rejoins, deadline clusters,
event loop lag, audio gaps, swap and page faults. Verify all eligible Guilds
return. Revisit if listeners exceed the seven-second swap budget, pending
restore warnings recur or the stalls persist despite staggered rejoins.
