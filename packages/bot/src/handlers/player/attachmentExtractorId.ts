import type { Track } from 'discord-player'

/** discord-player's AttachmentExtractor, which the guarded one inherits. */
export const ATTACHMENT_EXTRACTOR_ID = 'com.discord-player.attachmentextractor'

export const isAttachmentTrack = (track: Track): boolean =>
    track.extractor?.identifier === ATTACHMENT_EXTRACTOR_ID
