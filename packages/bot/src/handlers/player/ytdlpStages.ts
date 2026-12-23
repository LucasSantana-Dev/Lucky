/**
 * Splits a yt-dlp stream start into its steps. The attempt log only had the
 * total (p50 about 4.5 s with cookies, prod 2026-12-23), which cannot tell a
 * slow page from a slow JS challenge or from the pre-roll wait, and a guess at
 * that made starts 3 s slower (#3843, reverted). yt-dlp already prints a line
 * when each step begins; it only has to run without --quiet.
 */
export type YtDlpStages = {
    /** Milliseconds from the spawn to the first line of each step. */
    extractAtMs?: number
    webpageAtMs?: number
    configAtMs?: number
    playerJsAtMs?: number
    playerApiAtMs?: number
    challengeAtMs?: number
    manifestAtMs?: number
    formatAtMs?: number
    downloadAtMs?: number
    /** Seconds yt-dlp sleeps because the site asks for it (pre-roll ad). */
    siteWaitS?: number
    formatId?: string
}

type StepKey = Exclude<keyof YtDlpStages, 'siteWaitS' | 'formatId'>

const STEPS: ReadonlyArray<[StepKey, RegExp]> = [
    ['extractAtMs', /^\[youtube\] Extracting URL/],
    ['webpageAtMs', /: Downloading webpage$/],
    ['configAtMs', /: Downloading .* config$/],
    ['playerJsAtMs', /: Downloading player /],
    ['playerApiAtMs', / player API JSON$/],
    ['challengeAtMs', /Solving JS challenges/],
    ['manifestAtMs', /: Downloading (?:m3u8|MPD) /],
    ['formatAtMs', /^\[info\] .*Downloading \d+ format\(s\)/],
    ['downloadAtMs', /^\[download\] Destination/],
]

export class YtDlpStageClock {
    private readonly startedAt = performance.now()
    private readonly stages: YtDlpStages = {}
    private partial = ''

    push(chunk: Buffer): void {
        const lines = (this.partial + chunk.toString()).split('\n')
        this.partial = lines.pop() ?? ''
        const at = Math.round(performance.now() - this.startedAt)
        for (const line of lines) this.read(line.trimEnd(), at)
    }

    snapshot(): YtDlpStages {
        return { ...this.stages }
    }

    private read(line: string, at: number): void {
        const step = STEPS.find(([, pattern]) => pattern.test(line))?.[0]
        if (step) this.stages[step] ??= at

        const formatId = /format\(s\): (\S+)/.exec(line)?.[1]
        if (formatId) this.stages.formatId ??= formatId

        const wait = /^\[download\] Sleeping ([\d.]+) seconds/.exec(line)?.[1]
        if (wait) this.stages.siteWaitS ??= Number(wait)
    }
}

/** The line that says why yt-dlp failed, past the progress lines before it. */
export function ytDlpFailureLine(stderr: string): string {
    const lines = stderr.trim().split('\n')
    return (
        lines.find((line) => line.startsWith('ERROR')) ??
        lines.find((line) => !line.startsWith('[')) ??
        ''
    )
}
