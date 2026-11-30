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

## Discord setup (done 2026-11-30)

- Community is on (rules in `📌-start-here`, Discord notices in `🔒-staff`).
- `📣-announcements` is an Announcement channel, so posts can be published.
- `UPDATES_FOLLOW_URL` is a permanent invite to that channel.

If the channel ever goes back to plain text, the bot still posts, logs a
warning, and followers receive nothing.
