import { escapeMarkdown } from 'discord.js'
import type { Track } from 'discord-player'
import type { TFunction } from 'i18next'
import { featureToggleService } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { readSongDna } from '../../services/songDna/geniusSongDna'

/**
 * The "🧬 samples X" line under the title on the now-playing panel, or ''.
 * Never waits on Genius: a first sight of the song starts the lookup and
 * `onFound` redraws the panel when a link comes back.
 */
export async function songDnaLine(
    guildId: string,
    track: Pick<Track, 'title' | 'author'>,
    t: TFunction,
    onFound: () => void,
): Promise<string> {
    try {
        if (!(await featureToggleService.isEnabled('SONG_DNA', { guildId }))) {
            return ''
        }
    } catch (error) {
        warnLog({ message: 'songDna: toggle check failed', error })
        return ''
    }
    const read = readSongDna(track.title, track.author ?? '', () => onFound())
    if (read.state !== 'ready' || !read.link) return ''
    const { kind, title, artist, url } = read.link
    const song = escapeMarkdown(artist ? `${title} (${artist})` : title)
    return `\n-# 🧬 ${t(`music.songDna.${kind}`, { song })} · [Genius](<${url}>)`
}
