/**
 * YouTube Integration Smoke Test
 *
 * Verifies that the required YouTube music dependencies (youtubei.js /
 * discord-player-youtubei) are installed and resolvable in CI.
 *
 * SKIP_CONDITION: This test is ONLY run in CI when YOUTUBE_SMOKE_TEST=true env var is set.
 * Skipped locally to avoid developer network flakes and credential requirements.
 */

const IS_YOUTUBE_SMOKE_TEST_ENABLED = process.env.YOUTUBE_SMOKE_TEST === 'true'

const describeIfEnabled: (
    name: string,
    fn: () => void,
    timeout?: number,
) => void = IS_YOUTUBE_SMOKE_TEST_ENABLED ? describe : describe.skip

describeIfEnabled(
    'YouTube Integration Smoke Test',
    () => {
        it('resolves discord-player-youtubei, the YouTube extractor the bot registers', () => {
            // The describe is already gated on YOUTUBE_SMOKE_TEST, so once this
            // runs a missing package must fail it: no try/catch, no CI check.
            expect(() =>
                require.resolve('discord-player-youtubei'),
            ).not.toThrow()
        })
    },
    60000, // 60 second timeout for YouTube operations
)
