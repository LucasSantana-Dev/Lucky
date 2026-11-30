// Initials and a steady tint per name for artists without a photo, so a
// grid or ranking does not show a column of identical dark circles.
const AVATAR_HUES = [262, 285, 230, 200, 320, 25] as const

export function avatarFallback(name: string): {
    initials: string
    hue: number
} {
    const words = name
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean)
    const initials = (
        words.length > 1
            ? `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`
            : (words[0] ?? name).slice(0, 2)
    ).toUpperCase()
    let hash = 0
    for (const ch of name.toLowerCase()) {
        hash = (hash * 31 + ch.codePointAt(0)!) >>> 0
    }
    return { initials, hue: AVATAR_HUES[hash % AVATAR_HUES.length]! }
}
