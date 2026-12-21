import { ExtractorExecutionContext } from 'discord-player'
import { partial } from '../../../tests/utils/partial.js'
import { useExtractorSnapshot } from './extractorSnapshot'

it('continues to the next fallback after a failed Spotify bridge', async () => {
    const context = new ExtractorExecutionContext(partial({ options: {} }))
    useExtractorSnapshot(context)
    for (const [identifier, priority] of [
        ['youtube', 1],
        ['spotify', 2],
    ] as const) {
        context.store.set(
            identifier,
            partial({
                identifier,
                priority,
                bridge: async () => null,
            }),
        )
    }

    const visited: string[] = []
    await context.run(async (extractor) => {
        visited.push(extractor.identifier)
        // Bound the regression so a broken iterator cannot hang Jest.
        if (visited.length > 2) return true
        if (extractor.identifier === 'spotify') {
            await context.requestBridge(partial({}), extractor)
        }
        return false
    })

    expect(visited).toEqual(['spotify', 'youtube'])
})
