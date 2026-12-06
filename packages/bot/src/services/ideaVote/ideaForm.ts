import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelFlags,
    EmbedBuilder,
    LabelBuilder,
    MessageFlags,
    ModalBuilder,
    PermissionFlagsBits,
    StringSelectMenuBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ButtonInteraction,
    type Client,
    type ForumChannel,
    type GuildForumTag,
    type ModalSubmitInteraction,
    type ThreadChannel,
} from 'discord.js'
import type { TFunction } from 'i18next'
import { SupportReportService } from '@lucky/shared/services'
import { errorLog, infoLog, warnLog } from '@lucky/shared/utils'
import { translatorForInteraction } from '../../i18n/translatorForInteraction'
import {
    IDEA_FORM_BUTTON_ID,
    readArchived,
    recordIdeaVote,
    resetIdeasCache,
    resolveIdeasForum,
    shippedTagId,
    updateIdeaCounter,
} from './ideaVote'

/**
 * "Suggest an idea" form for the support server's 💡-ideas forum.
 *
 * Writing a forum post by hand asks a lot (title, tag, a clear text), so
 * people wrote one line or nothing. The button opens a short form and Lucky
 * posts the idea in the forum as one organised embed, crediting and
 * mentioning the author. The button lives in a locked, pinned post at the
 * top of the forum and, when ideas are open, next to the vote buttons of the
 * weekly recap, so people in any server can suggest without joining the
 * support server. The author's own vote is counted at once.
 */

const TITLE_FIELD_ID = 'idea_form_title'
const TAG_FIELD_ID = 'idea_form_tag'
const PROBLEM_FIELD_ID = 'idea_form_problem'
const HOW_FIELD_ID = 'idea_form_how'

/** Forum post titles go up to 100; keep room for nothing else. */
const TITLE_MAX_LENGTH = 90
const TEXT_MAX_LENGTH = 1000
const MODAL_TIMEOUT_MS = 15 * 60 * 1000
/** Discord's select menus hold at most 25 options. */
const MAX_TAG_OPTIONS = 25
/** One idea per person per window, so a stuck finger cannot flood the forum. */
export const IDEA_COOLDOWN_MS = 5 * 60 * 1000
const BRAND_COLOR = 0x8b5cf6
const CONTEXT_MAX_LENGTH = 4000

const lastIdeaAt = new Map<string, number>()
/** People whose idea is being posted right now. Checked and set with no
 * await in between, so two forms sent at once post one idea. */
const posting = new Set<string>()

/** Milliseconds left before this person can post again; 0 when free. */
function cooldownLeft(userId: string, now: number): number {
    const last = lastIdeaAt.get(userId)
    return last === undefined ? 0 : Math.max(0, IDEA_COOLDOWN_MS - (now - last))
}

/** Records a posted idea and drops cooldowns that already ran out, so the
 * map only holds people inside the window. */
function markIdeaPosted(userId: string, at: number): void {
    for (const [id, when] of lastIdeaAt) {
        if (at - when >= IDEA_COOLDOWN_MS) lastIdeaAt.delete(id)
    }
    lastIdeaAt.set(userId, at)
}

/** Test helper: forget the cooldowns. */
export function resetIdeaCooldowns(): void {
    lastIdeaAt.clear()
    posting.clear()
}

let service: SupportReportService | null = null
function inbox(): SupportReportService {
    service ??= new SupportReportService()
    return service
}

/** Tags a person can pick: everything but the Shipped marker. */
export function selectableTags(forum: ForumChannel): GuildForumTag[] {
    const shipped = shippedTagId(forum)
    return forum.availableTags
        .filter((tag) => tag.id !== shipped)
        .slice(0, MAX_TAG_OPTIONS)
}

export { IDEA_FORM_BUTTON_ID }

/** The "Suggest an idea" button, labelled in the reader's language. */
export function buildIdeaFormButton(label: string): ButtonBuilder {
    return new ButtonBuilder()
        .setCustomId(IDEA_FORM_BUTTON_ID)
        .setLabel(label)
        .setEmoji('✏️')
        .setStyle(ButtonStyle.Primary)
}

/** The first message of the pinned post at the top of the forum. */
export function buildIdeaPanel(t: TFunction): {
    embeds: EmbedBuilder[]
    components: ActionRowBuilder<ButtonBuilder>[]
} {
    const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setTitle(t('ideas.form.panel.title'))
        .setDescription(
            [
                t('ideas.form.panel.howItWorks'),
                t('ideas.form.panel.credit'),
                t('ideas.form.panel.votes'),
            ].join('\n\n'),
        )
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        buildIdeaFormButton(t('ideas.form.button')),
    )
    return { embeds: [embed], components: [row] }
}

export function buildIdeaModal(
    customId: string,
    t: TFunction,
    tags: GuildForumTag[],
): ModalBuilder {
    const labels: LabelBuilder[] = [
        new LabelBuilder()
            .setLabel(t('ideas.form.modal.titleLabel'))
            .setDescription(t('ideas.form.modal.titleHint'))
            .setTextInputComponent(
                new TextInputBuilder()
                    .setCustomId(TITLE_FIELD_ID)
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true)
                    .setMinLength(4)
                    .setMaxLength(TITLE_MAX_LENGTH),
            ),
    ]
    if (tags.length > 0) {
        labels.push(
            new LabelBuilder()
                .setLabel(t('ideas.form.modal.tagLabel'))
                .setStringSelectMenuComponent(
                    new StringSelectMenuBuilder()
                        .setCustomId(TAG_FIELD_ID)
                        .setRequired(false)
                        .addOptions(
                            tags.map((tag) => ({
                                label: tag.name,
                                value: tag.id,
                                ...(tag.emoji?.name
                                    ? { emoji: { name: tag.emoji.name } }
                                    : {}),
                            })),
                        ),
                ),
        )
    }
    labels.push(
        new LabelBuilder()
            .setLabel(t('ideas.form.modal.problemLabel'))
            .setDescription(t('ideas.form.modal.problemHint'))
            .setTextInputComponent(
                new TextInputBuilder()
                    .setCustomId(PROBLEM_FIELD_ID)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(true)
                    .setMinLength(10)
                    .setMaxLength(TEXT_MAX_LENGTH),
            ),
        new LabelBuilder()
            .setLabel(t('ideas.form.modal.howLabel'))
            .setDescription(t('ideas.form.modal.howHint'))
            .setTextInputComponent(
                new TextInputBuilder()
                    .setCustomId(HOW_FIELD_ID)
                    .setStyle(TextInputStyle.Paragraph)
                    .setRequired(false)
                    .setMaxLength(TEXT_MAX_LENGTH),
            ),
    )
    return new ModalBuilder()
        .setCustomId(customId)
        .setTitle(t('ideas.form.modal.title'))
        .addLabelComponents(...labels)
}

export type IdeaSubmission = {
    title: string
    problem: string
    how: string
    tag: GuildForumTag | null
    authorId: string
    displayName: string
    username: string
    avatarUrl: string | null
    /** Name of the server the form was sent from, when not the support one. */
    fromServer: string | null
}

/** The idea as Lucky posts it: author on top, then what it solves and how. */
export function buildIdeaEmbed(
    idea: IdeaSubmission,
    t: TFunction,
    now = new Date(),
): EmbedBuilder {
    const embed = new EmbedBuilder()
        .setColor(BRAND_COLOR)
        .setAuthor({
            name: t('ideas.form.post.author', { name: idea.displayName }),
            ...(idea.avatarUrl ? { iconURL: idea.avatarUrl } : {}),
        })
        .setTitle(`💡 ${idea.title}`)
        .addFields({
            name: t('ideas.form.post.problem'),
            value: idea.problem,
        })
    if (idea.how) {
        embed.addFields({ name: t('ideas.form.post.how'), value: idea.how })
    }
    const meta = [t('ideas.form.post.by', { user: `<@${idea.authorId}>` })]
    if (idea.tag) {
        meta.push(t('ideas.form.post.tag', { tag: idea.tag.name }))
    }
    embed.addFields({ name: '​', value: meta.join(' · ') })
    embed
        .setFooter({
            text: idea.fromServer
                ? t('ideas.form.post.footerFrom', {
                      username: idea.username,
                      server: idea.fromServer,
                  })
                : t('ideas.form.post.footer', { username: idea.username }),
        })
        .setTimestamp(now)
    return embed
}

export function buildIdeaInboxContext(
    idea: IdeaSubmission,
    url: string,
): string {
    const lines = [
        `# ${idea.title}`,
        `${idea.displayName} (@${idea.username}):`,
        idea.problem,
    ]
    if (idea.how) lines.push('', idea.how)
    lines.push(url)
    return lines.join('\n').slice(0, CONTEXT_MAX_LENGTH)
}

/** Lucky's own posts in the forum that are locked: the panel and nothing
 * else, since idea posts stay open for discussion. */
function isPanelCandidate(thread: ThreadChannel, botId: string): boolean {
    return thread.ownerId === botId && Boolean(thread.locked)
}

async function hasPanelButton(thread: ThreadChannel): Promise<boolean> {
    const starter = await thread.fetchStarterMessage().catch(() => null)
    if (!starter) return false
    return starter.components.some((row) =>
        'components' in row
            ? row.components.some(
                  (c) => 'customId' in c && c.customId === IDEA_FORM_BUTTON_ID,
              )
            : false,
    )
}

/**
 * Once the panel is up, new posts go through the form only: @everyone loses
 * "Create Posts" (SendMessages on a forum), replies inside posts stay open.
 * Lucky gets its own allow first, so it can still post ideas. Runs once:
 * an @everyone overwrite that already denies posting is left alone.
 */
export async function restrictIdeaPosting(
    forum: ForumChannel,
    botId: string,
): Promise<void> {
    const everyoneId = forum.guild.roles.everyone.id
    const current = forum.permissionOverwrites.cache.get(everyoneId)
    if (current?.deny.has(PermissionFlagsBits.SendMessages)) return
    try {
        await forum.permissionOverwrites.edit(
            botId,
            {
                SendMessages: true,
                SendMessagesInThreads: true,
                ManageThreads: true,
            },
            { reason: 'Ideas go through the Suggest an idea form' },
        )
        await forum.permissionOverwrites.edit(
            everyoneId,
            { SendMessages: false },
            { reason: 'Ideas go through the Suggest an idea form' },
        )
        infoLog({
            message: 'idea form: forum posting limited to the form',
            data: { forumId: forum.id },
        })
    } catch (error) {
        warnLog({
            message: 'idea form: could not limit forum posting',
            data: { forumId: forum.id },
            error,
        })
    }
}

/** On boot, opens the pinned "Suggest an idea" post at the top of the ideas
 * forum unless it is already there. Best-effort: a failure only logs. */
export async function ensureIdeaPanel(client: Client): Promise<void> {
    try {
        const forum = resolveIdeasForum(client)
        const botId = client.user?.id
        if (!forum || !botId) return

        const [active, archived] = await Promise.all([
            forum.threads.fetchActive().catch(() => null),
            readArchived(forum),
        ])
        const candidates = [
            ...(active?.threads.values() ?? []),
            ...archived,
        ].filter(
            (th) => th.parentId === forum.id && isPanelCandidate(th, botId),
        )
        for (const thread of candidates) {
            if (!(await hasPanelButton(thread))) continue
            // A pin that failed on an earlier boot gets another try.
            if (!thread.flags?.has(ChannelFlags.Pinned)) {
                await thread.pin().catch(() => undefined)
            }
            await restrictIdeaPosting(forum, botId)
            return
        }

        const t = await translatorForInteraction({
            guildId: forum.guildId,
            guild: forum.guild,
        })
        const requiresTag = forum.flags?.has(ChannelFlags.RequireTag) ?? false
        const firstTag = selectableTags(forum)[0]
        const thread = await forum.threads.create({
            name: t('ideas.form.panel.postTitle'),
            message: buildIdeaPanel(t),
            ...(requiresTag && firstTag ? { appliedTags: [firstTag.id] } : {}),
            reason: 'Suggest an idea panel',
        })
        // Pinned so it stays on top; locked so the post stays a button and
        // the recap never offers it as an idea to vote on.
        await thread.pin().catch((error: unknown) => {
            warnLog({
                message: 'idea form: could not pin the panel',
                data: { threadId: thread.id },
                error,
            })
        })
        await thread.setLocked(true).catch((error: unknown) => {
            warnLog({
                message: 'idea form: could not lock the panel',
                data: { threadId: thread.id },
                error,
            })
        })
        infoLog({
            message: 'idea form: panel posted',
            data: { threadId: thread.id },
        })
        await restrictIdeaPosting(forum, botId)
    } catch (error) {
        errorLog({ message: 'idea form: panel failed', error })
    }
}

function readSubmission(
    submit: ModalSubmitInteraction,
    tags: GuildForumTag[],
    supportGuildId: string,
): IdeaSubmission {
    const fields = submit.fields
    let tagId: string | undefined
    if (tags.length > 0) {
        try {
            tagId = fields.getStringSelectValues(TAG_FIELD_ID)[0]
        } catch {
            tagId = undefined
        }
    }
    const member = submit.member
    return {
        title: fields.getTextInputValue(TITLE_FIELD_ID).trim(),
        problem: fields.getTextInputValue(PROBLEM_FIELD_ID).trim(),
        how: fields.getTextInputValue(HOW_FIELD_ID)?.trim() ?? '',
        tag: tags.find((tag) => tag.id === tagId) ?? null,
        authorId: submit.user.id,
        displayName:
            (member && 'displayName' in member
                ? member.displayName
                : undefined) ??
            submit.user.globalName ??
            submit.user.username,
        username: submit.user.username,
        avatarUrl: submit.user.displayAvatarURL?.() ?? null,
        fromServer:
            submit.guild && submit.guildId !== supportGuildId
                ? submit.guild.name
                : null,
    }
}

async function postIdea(
    forum: ForumChannel,
    idea: IdeaSubmission,
): Promise<ThreadChannel> {
    // The forum is read in the support server's language, whatever the
    // author's language was.
    const t = await translatorForInteraction({
        guildId: forum.guildId,
        guild: forum.guild,
    })
    return forum.threads.create({
        name: idea.title.slice(0, TITLE_MAX_LENGTH),
        ...(idea.tag ? { appliedTags: [idea.tag.id] } : {}),
        message: {
            content: t('ideas.form.post.mention', {
                user: `<@${idea.authorId}>`,
            }),
            embeds: [buildIdeaEmbed(idea, t)],
            allowedMentions: { users: [idea.authorId] },
        },
        reason: `Idea from ${idea.username}`,
    })
}

/** "Suggest an idea": shows the form, posts the idea in the forum with the
 * author's credit, counts the author's vote and mirrors it to the inbox. */
export async function handleIdeaFormButton(
    interaction: ButtonInteraction,
    clock: () => number = Date.now,
): Promise<void> {
    const t = await translatorForInteraction(interaction)
    const forum = resolveIdeasForum(interaction.client)
    if (!forum) {
        await interaction.reply({
            content: t('ideas.form.unavailable'),
            flags: MessageFlags.Ephemeral,
        })
        return
    }
    const userId = interaction.user.id
    const wait = cooldownLeft(userId, clock())
    if (wait > 0) {
        await interaction.reply({
            content: t('ideas.form.cooldown', {
                minutes: Math.ceil(wait / 60_000),
            }),
            flags: MessageFlags.Ephemeral,
        })
        return
    }

    const tags = selectableTags(forum)
    const customId = `idea_form_modal_${interaction.id}`
    await interaction.showModal(buildIdeaModal(customId, t, tags))
    const submit = await interaction
        .awaitModalSubmit({
            filter: (i) =>
                i.user.id === interaction.user.id && i.customId === customId,
            time: MODAL_TIMEOUT_MS,
        })
        .catch(() => null)
    if (!submit) return

    await submit.deferReply({ flags: MessageFlags.Ephemeral })
    const idea = readSubmission(submit, tags, forum.guildId)
    // Discord's minimum length counts spaces; a blank idea is refused here.
    if (!idea.title || !idea.problem) {
        await submit.editReply(t('ideas.form.empty'))
        return
    }
    // Checked again on submit: a second form opened meanwhile, or one left
    // open past the window, must not post a second idea.
    const waitNow = cooldownLeft(userId, clock())
    if (waitNow > 0 || posting.has(userId)) {
        await submit.editReply(
            t('ideas.form.cooldown', {
                minutes: Math.max(1, Math.ceil(waitNow / 60_000)),
            }),
        )
        return
    }
    posting.add(userId)
    try {
        await publishIdea(submit, forum, idea, t, clock)
    } finally {
        posting.delete(userId)
    }
}

async function publishIdea(
    submit: ModalSubmitInteraction,
    forum: ForumChannel,
    idea: IdeaSubmission,
    t: TFunction,
    clock: () => number,
): Promise<void> {
    let thread: ThreadChannel
    try {
        thread = await postIdea(forum, idea)
    } catch (error) {
        errorLog({ message: 'idea form: post failed', error })
        await submit.editReply(t('ideas.form.failed'))
        return
    }
    markIdeaPosted(submit.user.id, clock())
    infoLog({
        message: 'idea form: idea posted',
        data: {
            threadId: thread.id,
            guildId: submit.guildId,
            tag: idea.tag?.name ?? null,
        },
    })
    await submit.editReply(t('ideas.form.posted', { url: thread.url }))

    // The author is the idea's first vote; the counter shows it right away.
    try {
        const { count } = await recordIdeaVote(
            thread.id,
            submit.user.id,
            submit.guildId,
        )
        resetIdeasCache()
        await updateIdeaCounter(thread, count)
    } catch (error) {
        warnLog({ message: 'idea form: first vote failed', error })
    }
    try {
        await inbox().create({
            context: buildIdeaInboxContext(idea, thread.url),
            guildId: submit.guildId ?? undefined,
            surface: 'discord',
            errorCategory: 'idea',
            submissionKey: `idea:${submit.id}`,
        })
    } catch (error) {
        warnLog({ message: 'idea form: inbox mirror failed', error })
    }
}
