import type { Track } from 'discord-player'

/** discord-player's AttachmentExtractor, which the guarded one inherits. */
export const ATTACHMENT_EXTRACTOR_ID = 'com.discord-player.attachmentextractor'

export const isAttachmentTrack = (track: Track): boolean =>
    track.extractor?.identifier === ATTACHMENT_EXTRACTOR_ID

// The host of a link sees the address of the server the bot runs on, so only
// hosts whose uploaders cannot read access logs belong here. Their subdomains
// are included.
export const DIRECT_LINK_HOSTS: readonly string[] = [
    'cdn.discordapp.com',
    'media.discordapp.net',
    'archive.org',
    'raw.githubusercontent.com',
]
