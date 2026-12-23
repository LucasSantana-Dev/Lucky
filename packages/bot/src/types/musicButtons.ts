export const MUSIC_BUTTON_IDS = {
    PREVIOUS: 'music_previous',
    PAUSE_RESUME: 'music_pause_resume',
    SKIP: 'music_skip',
    SHUFFLE: 'music_shuffle',
    LOOP: 'music_loop',
    STOP: 'music_stop',
    CLEAR_QUEUE: 'music_clear_queue',
    CLEAR_AUTOPLAY: 'music_clear_autoplay',
    LIKE: 'music_like',
    DISLIKE: 'music_dislike',
    MORE_CONTROLS: 'music_more_controls',
    QUEUE: 'music_queue',
} as const

/** On a "queued" /play reply; the queued track's id follows. */
export const PLAY_NOW_BUTTON_PREFIX = 'music_play_now:'
export const QUEUE_BUTTON_PREFIX = 'queue_page'
export const LEADERBOARD_BUTTON_PREFIX = 'leaderboard_page'

export type MusicButtonId =
    (typeof MUSIC_BUTTON_IDS)[keyof typeof MUSIC_BUTTON_IDS]
