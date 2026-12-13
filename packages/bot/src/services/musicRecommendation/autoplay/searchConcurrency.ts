// Text searches one autoplay collector runs at once. Each search became a
// Deezer lookup plus a YouTube search when Deezer turned into the catalog of
// record (#3615, 2.105.0), and the seed-similar and related-artist collectors
// ran their 10 and 6 searches one after another: the refill went from ~11 s
// to ~18 s p50 (Sentry "Autoplay audit" durationMs, 6/12 22:00 UTC onward),
// close enough to the 30 s REPLENISH_DEADLINE_MS that slow passes missed it
// and autoplay stopped (LUCKY-8G, LUCKY-95, 13/12). Four keeps Deezer and
// YouTube well under their rate limits while cutting the wait to a quarter.
export const AUTOPLAY_SEARCH_CONCURRENCY = 4
