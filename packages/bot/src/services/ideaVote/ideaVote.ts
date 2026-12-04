import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    MessageFlags,
    type ButtonInteraction,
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

/** Archived posts read per refresh; forum posts archive after inactivity. */
const ARCHIVED_TO_READ = 50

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

function shippedTagId(forum: ForumChannel): string | null {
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
            forum.threads
                .fetchArchived({ type: 'public', limit: ARCHIVED_TO_READ })
                .catch(() => null),
        ])
        const threads = new Map<string, ThreadChannel>()
        for (const th of active.threads.values()) {
            if (th.parentId === forum.id) threads.set(th.id, th)
        }
        for (const th of archived?.threads.values() ?? []) {
            threads.set(th.id, th)
        }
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

function clipLabel(text: string): string {
    return text.length > LABEL_LIMIT
        ? `${text.slice(0, LABEL_LIMIT - 1)}…`
        : text
}

/** One button per idea, on its own row under the recap's buttons. */
export function buildIdeaVoteRow(
    ideas: RecapIdea[],
): ActionRowBuilder<ButtonBuilder> | null {
    if (ideas.length === 0) return null
    return new ActionRowBuilder<ButtonBuilder>().addComponents(
        ideas.map((idea) =>
            new ButtonBuilder()
                .setCustomId(`${IDEA_VOTE_BUTTON_PREFIX}${idea.id}`)
                .setLabel(clipLabel(idea.name))
                .setEmoji('💡')
                .setStyle(ButtonStyle.Secondary),
        ),
    )
}

/** Tracked link to the support server, falling back to the raw invite. */
export function communityUrl(medium: string): string {
    return buildTrackedCommunityUrl('bot', medium) ?? SUPPORT_SERVER_INVITE_URL
}

/** The recap field that sits above the vote buttons. */
export function recapIdeasField(t: TFunction): { name: string; value: string } {
    return {
        name: t('music.recap.ideasName'),
        value: t('music.recap.ideasValue', {
            url: communityUrl('recap_ideas'),
        }),
    }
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

/**
 * Creates or edits the bot's counter message in the idea's forum post, in the
 * support server's language. Never throws: the vote is already stored.
 */
export async function updateIdeaCounter(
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
        const recent = await thread.messages.fetch({ limit: 50 })
        const existing = recent.find(
            (m) =>
                m.author.id === botId && m.content.startsWith(COUNTER_MARKER),
        )
        if (existing) {
            await existing.edit({ content, allowedMentions: { parse: [] } })
        } else {
            await thread.send({ content, allowedMentions: { parse: [] } })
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
        await interaction.reply({
            content: added
                ? t('ideas.voted', { idea: thread.name, count, url })
                : t('ideas.alreadyVoted', { idea: thread.name, count, url }),
            flags: MessageFlags.Ephemeral,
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
