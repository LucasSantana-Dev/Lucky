// discord-player keeps every played track in queue.history by default
// (maxHistorySize = Infinity). A 24/7 session grew it forever, and the
// autoplay refill walks the whole history on every track change (exclusion
// keys, anchors, artist shares), so each refill got slower the longer the
// session ran. 200 covers the Back button and every autoplay window
// (the persisted 150-row history still guards repeats beyond it).
export const SESSION_HISTORY_MAX = 200

export const capSessionHistory = (queue: {
    maxHistorySize: number
    setMaxHistorySize: (size: number) => void
}): void => {
    if (!Number.isFinite(queue.maxHistorySize)) {
        queue.setMaxHistorySize(SESSION_HISTORY_MAX)
    }
}
