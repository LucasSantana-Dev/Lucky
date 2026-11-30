import type { TFunction } from 'i18next'
import type { TrackInfo } from '@/types'

/**
 * The readable "why it played" line for an autoplay pick, in the viewer's
 * language. A pick without the structured reason (from an older bot) says
 * it was autoplay; a song someone asked for gets no line.
 */
export function whyPlayedText(
    t: TFunction,
    track: Pick<TrackInfo, 'recommendationReason' | 'recommendationWhy'>,
): string | null {
    const why = track.recommendationWhy
    if (why) return t(`music.whyPlayed.${why.kind}`, { ...why })
    return track.recommendationReason ? t('music.whyPlayed.autoplay') : null
}
