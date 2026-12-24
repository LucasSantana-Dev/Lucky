import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
} from '@jest/globals'
import { YtDlpStageClock, ytDlpFailureLine } from './ytdlpStages'

describe('YtDlpStageClock', () => {
    beforeEach(() => {
        jest.useFakeTimers()
    })
    afterEach(() => {
        jest.useRealTimers()
    })

    const at = (ms: number, clock: YtDlpStageClock, text: string) => {
        jest.advanceTimersByTime(ms)
        clock.push(Buffer.from(text))
    }

    it('times each step of a logged-in start from the lines yt-dlp prints', () => {
        const clock = new YtDlpStageClock()
        at(600, clock, '[youtube] Extracting URL: https://youtu.be/abc\n')
        at(10, clock, '[youtube] abc: Downloading webpage\n')
        at(700, clock, '[youtube] abc: Downloading tv client config\n')
        at(300, clock, '[youtube] abc: Downloading player 1a2b3c4d-main\n')
        at(
            200,
            clock,
            '[youtube] abc: Downloading tv downgraded player API JSON\n',
        )
        at(
            250,
            clock,
            '[youtube] [jsc:node] Solving JS challenges using node\n',
        )
        at(900, clock, '[youtube] abc: Downloading m3u8 information\n')
        at(100, clock, '[info] abc: Downloading 1 format(s): 251-drc\n')
        at(
            5,
            clock,
            '[download] Sleeping 4.50 seconds as required by the site...\n',
        )
        at(4500, clock, '[download] Destination: -\n')

        expect(clock.snapshot()).toEqual({
            extractAtMs: 600,
            webpageAtMs: 610,
            configAtMs: 1310,
            playerJsAtMs: 1610,
            playerApiAtMs: 1810,
            challengeAtMs: 2060,
            manifestAtMs: 2960,
            formatAtMs: 3060,
            formatId: '251-drc',
            siteWaitS: 4.5,
            downloadAtMs: 7565,
        })
    })

    it('keeps the first time of a step that repeats', () => {
        const clock = new YtDlpStageClock()
        at(100, clock, '[youtube] abc: Downloading tv player API JSON\n')
        at(400, clock, '[youtube] abc: Downloading web player API JSON\n')
        expect(clock.snapshot()).toEqual({ playerApiAtMs: 100 })
    })

    it('waits for the rest of a line cut between two chunks', () => {
        const clock = new YtDlpStageClock()
        at(100, clock, '[info] abc: Downloading 1 form')
        expect(clock.snapshot()).toEqual({})
        at(50, clock, 'at(s): 140\n')
        expect(clock.snapshot()).toEqual({ formatAtMs: 150, formatId: '140' })
    })
})

describe('ytDlpFailureLine', () => {
    it('skips the steps printed before the error', () => {
        expect(
            ytDlpFailureLine(
                '[youtube] abc: Downloading webpage\nERROR: HTTP Error 403: Forbidden\nmore',
            ),
        ).toBe('ERROR: HTTP Error 403: Forbidden')
    })

    it('uses the first line that is not a step when nothing says ERROR', () => {
        expect(ytDlpFailureLine('[youtube] x\nTraceback (most recent)\n')).toBe(
            'Traceback (most recent)',
        )
    })

    it('is empty when only steps were printed', () => {
        expect(ytDlpFailureLine('[youtube] abc: Downloading webpage\n')).toBe(
            '',
        )
    })
})
