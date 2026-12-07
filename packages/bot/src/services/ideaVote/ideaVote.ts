import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
    escapeMarkdown,
    type ButtonInteraction,
    type Message,
    type Client,
    type ForumChannel,
    type ThreadChannel,
} from 'discord.js'
import type { TFunction } from 'i18next'
import {
    SUPPORT_GUILD_ID,
    SUPPORT_SERVER_INVITE_URL,
} from '@lucky/shared/constants'
import {
    errorLog,
    getPrismaClient,
    infoLog,
    warnLog,
} from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import { buildTrackedCommunityUrl } from '../../utils/general/trackedInviteUrl'

/**
 * Voting on the support server's 💡-ideas forum from any server.
 *
 * Only members of the support server could vote there, and almost nobody
 * joins it (read 2026-12-04: one active member). The weekly recap already
 * reaches every active server, so it carries up to three open ideas as
 * buttons. A vote is stored per idea and per user, and the idea's forum post
 * gets one bot message with the running count, so the forum stays the one
 * place where ideas live. No DM and no extra message in the voter's server
 * (decisions/2026-06-18-in-bot-growth.md).
 */

/** Custom id prefix of the vote buttons; the rest is the forum thread id. */
export const IDEA_VOTE_BUTTON_PREFIX = 'idea_vote:'

/** How many ideas the recap offers. */
export const RECAP_IDEAS_LIMIT = 3

/** Discord's button label limit. */
const LABEL_LIMIT = 80

/** Archived posts read per page and the most pages per refresh; forum posts
 * archive after inactivity, so open ideas live mostly here. */
const ARCHIVED_PAGE = 100
const ARCHIVED_MAX_PAGES = 5

/** One scheduler pass posts many recaps; read the forum once per window. */
const IDEAS_CACHE_MS = 30 * 60 * 1000

/** Tag that marks an idea as done (set up with the forum, 2026-11-30). */
const SHIPPED_TAG = 'shipped'

/** Marker that finds the bot's counter message in a forum post. */
const COUNTER_MARKER = '🗳️'

export type RecapIdea = { id: string; name: string }

type IdeasCache = { at: number; ideas: RecapIdea[] }
let cache: IdeasCache | null = null

/** Test helper: forget the cached ideas. */
export function resetIdeasCache(): void {
    cache = null
}

/** The support server's ideas forum, or null when the bot cannot see it. */
export function resolveIdeasForum(client: Client): ForumChannel | null {
    const guild = client.guilds.cache.get(SUPPORT_GUILD_ID)
    if (!guild) return null
    const forum = guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildForum && c.name.includes('ideas'),
    )
    return (forum as ForumChannel | undefined) ?? null
}

export function shippedTagId(forum: ForumChannel): string | null {
    const tag = forum.availableTags.find(
        (t) => t.name.trim().toLowerCase() === SHIPPED_TAG,
    )
    return tag?.id ?? null
}

/** Votes per idea id, for the ideas given. */
async function voteCounts(ids: string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map()
    const rows = await getPrismaClient().ideaVote.groupBy({
        by: ['ideaId'],
        where: { ideaId: { in: ids } },
        _count: { _all: true },
    })
    return new Map(rows.map((r) => [r.ideaId, r._count._all]))
}

/**
 * Open ideas, most voted first, then newest. Posts tagged Shipped, locked
 * posts and the forum's own guidelines are left out.
 */
export function rankIdeas(
    threads: Array<
        Pick<ThreadChannel, 'id' | 'name' | 'appliedTags' | 'locked'> & {
            createdTimestamp: number | null
        }
    >,
    shippedId: string | null,
    votes: Map<string, number>,
    limit = RECAP_IDEAS_LIMIT,
): RecapIdea[] {
    return threads
        .filter((th) => !th.locked)
        .filter((th) => !shippedId || !th.appliedTags.includes(shippedId))
        .sort(
            (a, b) =>
                (votes.get(b.id) ?? 0) - (votes.get(a.id) ?? 0) ||
                (b.createdTimestamp ?? 0) - (a.createdTimestamp ?? 0),
        )
        .slice(0, limit)
        .map((th) => ({ id: th.id, name: th.name }))
}

/** Archived public posts, newest first, page by page up to the cap. A failed
 * page keeps what was read so far. */
export async function readArchived(
    forum: ForumChannel,
): Promise<ThreadChannel[]> {
    const out: ThreadChannel[] = []
    let before: Date | undefined
    for (let page = 0; page < ARCHIVED_MAX_PAGES; page++) {
        const res = await forum.threads
            .fetchArchived({ type: 'public', limit: ARCHIVED_PAGE, before })
            .catch(() => null)
        if (!res) break
        const batch = [...res.threads.values()]
        out.push(...batch)
        const last = batch.at(-1)?.archivedAt
        if (!res.hasMore || !last) break
        before = last
    }
    return out
}

/**
 * The ideas the weekly recap offers this pass. Empty when the forum is
 * missing or has nothing open: the recap then goes out as before.
 */
export async function loadRecapIdeas(
    client: Client,
    now = Date.now(),
): Promise<RecapIdea[]> {
    if (cache && now - cache.at < IDEAS_CACHE_MS) return cache.ideas
    const forum = resolveIdeasForum(client)
    if (!forum) {
        cache = { at: now, ideas: [] }
        return []
    }
    try {
        const [active, archived] = await Promise.all([
            forum.threads.fetchActive(),
            readArchived(forum),
        ])
        const threads = new Map<string, ThreadChannel>()
        for (const th of active.threads.values()) {
            if (th.parentId === forum.id) threads.set(th.id, th)
        }
        for (const th of archived) threads.set(th.id, th)
        const list = [...threads.values()]
        const votes = await voteCounts(list.map((th) => th.id))
        const ideas = rankIdeas(list, shippedTagId(forum), votes)
        cache = { at: now, ideas }
        return ideas
    } catch (error) {
        warnLog({
            message: 'idea vote: could not read the ideas forum',
            error,
        })
        cache = { at: now, ideas: [] }
        return []
    }
}

/** Clipped by code points, so an emoji is never cut in half. */
export function clipLabel(text: string): string {
    const chars = Array.from(text)
    return chars.length > LABEL_LIMIT
        ? `${chars.slice(0, LABEL_LIMIT - 1).join('')}…`
        : text
}

/** Custom id of the "Suggest an idea" button (ideaForm.ts handles it). */
export const IDEA_FORM_BUTTON_ID = 'idea_form'

/**
 * Forum titles of the ideas the support team posted, by key under
 * `ideas.titles`. The forum is in English, so a recap in another language
 * shows these translated; any other title (an idea someone suggested) keeps
 * its own words. Matched on the words alone, so the post's emoji may change.
 */
const IDEA_TITLE_KEYS: Record<string, string> = {
    'repeat button': 'repeatButton',
    'your own playlists, in every server': 'ownPlaylists',
    'go back or jump to any queued song': 'queueJump',
    'sleep timer': 'sleepTimer',
}

/** Leading emoji and spaces of a forum title ("🔁 Repeat button"). */
const LEAD = /^[^\p{L}\p{N}]+/u

/** The idea's title in the recap's language, emoji kept. */
export function ideaLabel(name: string, t?: TFunction): string {
    const words = name.replace(LEAD, '')
    const key = IDEA_TITLE_KEYS[words.trim().toLowerCase()]
    if (!t || !key) return name
    const lead = name.slice(0, name.length - words.length)
    return `${lead}${t(`ideas.titles.${key}`)}`
}

/** One button per idea, on its own row under the recap's buttons. With a
 * label, the row ends with "Suggest an idea", so people in any server can
 * add theirs without joining the support server. Every button is grey: the
 * recap's one coloured button is "Play this week's mix". */
export function buildIdeaVoteRow(
    ideas: RecapIdea[],
    suggestLabel?: string,
    t?: TFunction,
): ActionRowBuilder<ButtonBuilder> | null {
    if (ideas.length === 0) return null
    const buttons = ideas.map((idea) => {
        const button = new ButtonBuilder()
            .setCustomId(`${IDEA_VOTE_BUTTON_PREFIX}${idea.id}`)
            .setLabel(clipLabel(ideaLabel(idea.name, t)))
            .setStyle(ButtonStyle.Secondary)
        // A title that opens with its own emoji ("🔁 Repeat button") keeps
        // it; a second 💡 next to it reads as clutter.
        return LEAD.test(idea.name) ? button : button.setEmoji('💡')
    })
    if (suggestLabel) {
        buttons.push(
            new ButtonBuilder()
                .setCustomId(IDEA_FORM_BUTTON_ID)
                .setLabel(clipLabel(suggestLabel))
                .setEmoji('✏️')
                .setStyle(ButtonStyle.Secondary),
        )
    }
    return new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)
}

/** Tracked link to the support server, falling back to the raw invite. */
export function communityUrl(medium: string): string {
    return buildTrackedCommunityUrl('bot', medium) ?? SUPPORT_SERVER_INVITE_URL
}

/**
 * Stores one vote. Returns whether it was new and the idea's total; a second
 * click by the same person counts once.
 */
export async function recordIdeaVote(
    ideaId: string,
    discordUserId: string,
    guildId: string | null,
): Promise<{ added: boolean; count: number }> {
    const prisma = getPrismaClient()
    const created = await prisma.ideaVote.createMany({
        data: [{ ideaId, discordUserId, guildId }],
        skipDuplicates: true,
    })
    const count = await prisma.ideaVote.count({ where: { ideaId } })
    return { added: created.count > 0, count }
}

/** Pending counter updates per post, so two votes at once edit one message
 * in order instead of both posting a new one. */
const counterQueue = new Map<string, Promise<void>>()

/**
 * Creates or edits the bot's counter message in the idea's forum post, in the
 * support server's language. Updates for the same post run one at a time.
 * Never throws: the vote is already stored.
 */
export function updateIdeaCounter(
    thread: ThreadChannel,
    count: number,
): Promise<void> {
    const previous = counterQueue.get(thread.id) ?? Promise.resolve()
    const next = previous.then(() => writeIdeaCounter(thread, count))
    counterQueue.set(thread.id, next)
    void next.finally(() => {
        if (counterQueue.get(thread.id) === next) counterQueue.delete(thread.id)
    })
    return next
}

async function writeIdeaCounter(
    thread: ThreadChannel,
    count: number,
): Promise<void> {
    try {
        const botId = thread.client.user?.id
        const t = await translatorForInteraction({
            guildId: thread.guildId,
            guild: thread.guild,
        })
        const content = `${COUNTER_MARKER} ${t('ideas.counter', { count })}`
        const isCounter = (m: Message) =>
            m.author.id === botId && m.content.startsWith(COUNTER_MARKER)
        // The counter is pinned when created, so a long discussion does not
        // push it out of reach; the recent messages cover a failed pin.
        const pinned = await thread.messages.fetchPinned().catch(() => null)
        const existing =
            pinned?.find(isCounter) ??
            (await thread.messages.fetch({ limit: 50 })).find(isCounter)
        if (existing) {
            await existing.edit({ content, allowedMentions: { parse: [] } })
        } else {
            const sent = await thread.send({
                content,
                allowedMentions: { parse: [] },
            })
            await sent.pin().catch(() => undefined)
        }
    } catch (error) {
        warnLog({
            message: 'idea vote: could not update the counter',
            error,
            data: { ideaId: thread.id },
        })
    }
}

/** The forum post behind a vote button, only if it is in the ideas forum. */
async function ideaThread(
    interaction: ButtonInteraction,
    ideaId: string,
): Promise<ThreadChannel | null> {
    const forum = resolveIdeasForum(interaction.client)
    if (!forum) return null
    const channel = await interaction.client.channels
        .fetch(ideaId)
        .catch(() => null)
    if (!channel?.isThread() || channel.parentId !== forum.id) return null
    // A recap posted before an idea shipped or was locked keeps its button;
    // those votes are refused like on a missing post.
    if (channel.locked) return null
    const shipped = shippedTagId(forum)
    if (shipped && channel.appliedTags.includes(shipped)) return null
    return channel
}

/** "💡 {idea}" on the weekly recap. */
export async function handleIdeaVoteButton(
    interaction: ButtonInteraction,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const ideaId = interaction.customId.slice(IDEA_VOTE_BUTTON_PREFIX.length)
    try {
        const thread = await ideaThread(interaction, ideaId)
        if (!thread) {
            await interaction.reply({
                content: t('ideas.gone', { url: communityUrl('idea_gone') }),
                flags: MessageFlags.Ephemeral,
            })
            return
        }
        const { added, count } = await recordIdeaVote(
            ideaId,
            interaction.user.id,
            interaction.guildId,
        )
        const url = communityUrl('idea_voted')
        // Forum titles are user text: no Markdown tricks, no pings.
        const idea = escapeMarkdown(ideaLabel(thread.name, t))
        await interaction.reply({
            content: added
                ? t('ideas.voted', { idea, count, url })
                : t('ideas.alreadyVoted', { idea, count, url }),
            flags: MessageFlags.Ephemeral,
            allowedMentions: { parse: [] },
        })
        if (added) {
            infoLog({
                message: 'idea vote: counted',
                data: { ideaId, guildId: interaction.guildId, count },
            })
            resetIdeasCache()
            await updateIdeaCounter(thread, count)
        }
    } catch (error) {
        errorLog({ message: 'idea vote: failed', error, data: { ideaId } })
        if (!interaction.replied && !interaction.deferred) {
            await interaction
                .reply({
                    content: t('ideas.failed'),
                    flags: MessageFlags.Ephemeral,
                })
                .catch(() => undefined)
        }
    }
}
