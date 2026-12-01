import { escapeMarkdown } from 'discord.js'
import type { Track } from 'discord-player'
import type { TFunction } from 'i18next'
import { featureToggleService } from '@lucky/shared/services'
import { warnLog } from '@lucky/shared/utils'
import { LRUCache } from 'lru-cache'
import { readSongDna } from '../../services/songDna/geniusSongDna'

// The toggle reads the database; the panel redraws often, so ask once a minute.
const toggleCache = new LRUCache<string, { on: boolean }>({
    max: 5_000,
    ttl: 60_000,
})

async function isOn(guildId: string): Promise<boolean> {
    const hit = toggleCache.get(guildId)
    if (hit) return hit.on
    const on = await featureToggleService.isEnabled('SONG_DNA', { guildId })
    toggleCache.set(guildId, { on })
    return on
}

/** Test seam. */
export function resetSongDnaToggleCache(): void {
    toggleCache.clear()
}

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
        if (!(await isOn(guildId))) return ''
    } catch (error) {
        warnLog({ message: 'songDna: toggle check failed', error })
        return ''
    }
    const read = readSongDna(track.title, track.author ?? '', () => onFound())
    if (read.state !== 'ready' || !read.link) return ''
    const { kind, title, artist, url } = read.link
    const song = escapeMarkdown(artist ? `${title} (${artist})` : title)
    const text = t(`music.songDna.${kind}`, { song })
    return `\n-# 🧬 ${text} · [Genius](<${url}>)`
}
