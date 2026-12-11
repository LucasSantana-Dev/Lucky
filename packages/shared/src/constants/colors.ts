export const COLOR = {
    LUCKY_PURPLE: 0x9c27b0,
    /** Edo purple as the dark site draws it (--primary, hsl 262 40% 54%). */
    EDO_PURPLE_DARK: 0x7d5bb9,
    SPOTIFY_GREEN: 0x1db954,
    YOUTUBE_RED: 0xff0000,
    SOUNDCLOUD_ORANGE: 0xff5500,
    APPLE_MUSIC_RED: 0xfa2d48,
    TIDAL_BLUE: 0x1ab7ea,
    DISCORD_BLURPLE: 0x5865f2,
    TWITTER_RED: 0xd51007,
    FFMPEG_ORANGE: 0xff9900,
    SUCCESS_GREEN: 0x00ff00,
    ERROR_RED: 0xff0000,
    WARNING_GOLD: 0xffd700,
    ENABLED_GREEN: 0x51cf66,
    DISABLED_RED: 0xc92a2a,
    SETUP_PURPLE: 0x8b5cf6,
    INFO_GREEN: 0x22c55e,
    NEUTRAL_GRAY: 0x6b7280,
} as const

/** Type representing a valid key from the COLOR constants object. */
export type ColorKey = keyof typeof COLOR
