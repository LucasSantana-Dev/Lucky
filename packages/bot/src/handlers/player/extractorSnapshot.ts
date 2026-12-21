import type { ExtractorExecutionContext } from 'discord-player'

export function useExtractorSnapshot(context: ExtractorExecutionContext): void {
    const { store } = context
    // discord-player 7.2 sorts the shared store in place before each run.
    // Spotify's requestBridge starts a nested run. Clearing and reinserting
    // entries restarts a live Map iterator, retrying Spotify forever on
    // failure. Snapshot the sorted entries for each run on this player only.
    store.values = () => new Map(store).values()
}
