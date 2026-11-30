/**
 * Product updates for the support server's announcements channel.
 *
 * One entry per deploy batch, written in product language for the people who
 * use Lucky: what they can do now, never commits, PR numbers or library
 * bumps. The GitHub release feed already covers the technical side.
 *
 * Add the entry in the release PR, keyed by the version being released. On
 * boot the bot posts the newest entry whose version is not above the running
 * one, once (see updatesChannel.ts), so an entry keyed a patch lower than the
 * final release number still goes out. A batch with nothing worth telling
 * users simply gets no entry, and nothing is posted.
 *
 * Keep it short: a title, one or two sentences, and at most five highlights.
 */
export type UpdateHighlight = {
    /** Release version this entry ships with, without a leading "v". */
    version: string
    title: string
    summary: string
    highlights: string[]
    /** Optional screenshot shown under the text (https URL). */
    imageUrl?: string
}

export const UPDATE_HIGHLIGHTS: UpdateHighlight[] = [
    {
        version: '2.92.0',
        title: 'Lucky now has a web player',
        summary:
            'Your server dashboard opens as a music player: search, queue and play without typing a command.',
        highlights: [
            '🔎 Song suggestions while you type, and **Play now** to jump the queue',
            "📅 A **This week** page with your server's top songs, artists and listening clock",
            '🎤 Lyrics that find the song by title alone',
            '🖼️ Covers and artist photos across history and rankings',
            '🌎 Dashboard in English, Portuguese and Spanish',
        ],
    },
]
