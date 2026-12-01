// A live, acoustic or session recording of a song (Luk, 1/12: autoplay was
// playing live versions). Only where the marker is structural: inside
// brackets, or as the segment after a " - " separator ("- Live", "- Live at
// X"), so song names like "Live Forever" or "Live in the Moment" stay
// eligible. "Ao vivo" and
// "en vivo" are never part of a song name, so they count anywhere.
const LIVE_WORDS = String.raw`(?:live|ao\s+vivo|en\s+vivo|ac[uú]stic[oa]|acoustic|unplugged|in\s+concert|concert|session|sessions|tiny\s+desk)`
const LIVE_TAG_RE = new RegExp(
    String.raw`[([][^)\]]*\b${LIVE_WORDS}\b[^)\]]*[)\]]`,
    'i',
)
const LIVE_SUFFIX_RE = new RegExp(
    String.raw`\s[-–—|]\s+${LIVE_WORDS}(?:\s+(?:at|from|version|session|performance|concert)\b.*)?$`,
    'i',
)
const LIVE_ANYWHERE_RE = /\b(?:ao|en)\s+vivo\b/i
// Channels that only post live sessions: "KEXP", "NPR Music", "World Cafe".
// Not "COLORS": the author field is also an artist name.
const LIVE_CHANNEL_RE =
    /\b(?:kexp|npr music|tiny desk|world cafe|audiotree|sofar sounds)\b/i

export function isLiveVersion(track: {
    title?: string | null
    author?: string | null
}): boolean {
    const title = (track.title ?? '').trim()
    return (
        LIVE_TAG_RE.test(title) ||
        LIVE_SUFFIX_RE.test(title) ||
        LIVE_ANYWHERE_RE.test(title) ||
        LIVE_CHANNEL_RE.test(track.author ?? '')
    )
}
