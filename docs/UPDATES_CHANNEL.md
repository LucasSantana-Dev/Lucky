# Updates channel

The support server's `📣-announcements` channel is where Lucky tells people
what changed, in product language. Other servers opt in with Discord's
**Follow** button and get every post in a channel of their own. Nothing is
sent to a server that did not follow, and no DM goes out
(`decisions/2026-06-18-in-bot-growth.md`).

## How a post goes out

1. In the release PR, add one entry to
   `packages/bot/src/services/updatesChannel/highlights.ts`, keyed by the
   version being released: a title, one or two sentences, at most five
   highlights. Write what users can do now. No PR numbers, commits or
   dependency bumps (a test rejects them).
2. On the first boot of that release (the batch deploy), the bot posts the
   newest entry at or below its version in the announcements channel and
   publishes it, so followers receive it.
3. The footer carries the entry version, and the bot checks the last messages
   for it before posting, so restarts and rollbacks never post twice.

A batch with nothing worth telling users gets no entry, and nothing is
posted.

## Where people find it

- `/help` has a **Follow updates** button.
- The dashboard sidebar has a **Follow updates** link.

Both use `UPDATES_FOLLOW_URL` in `packages/shared/src/constants/support.ts`.

## One-time setup in Discord (server owner)

Publishing only works in an **Announcement** channel, and that channel type
needs **Community** on.

1. Server Settings, Enable Community (if it is off), follow the steps.
2. Right click `📣-announcements`, Edit Channel, Overview, turn on
   **Announcement Channel**, save.
3. Optional: Invite People on that channel, Never expire, No limit, and put
   the link in `UPDATES_FOLLOW_URL` so the button lands right on it.

While the channel is plain text the bot still posts, logs a warning, and
followers receive nothing.
