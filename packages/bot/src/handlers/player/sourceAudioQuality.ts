import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Util } from 'discord-player'
import { infoLog } from '@lucky/shared/utils'

const file = 'source-audio.txt'
export const audioFormatArgs = [
    '--print-to-file',
    'before_dl:%(acodec).32s|%(abr).16s|%(asr).16s|%(duration).16s',
    file,
]

const empty = {
    sourceCodec: null,
    sourceBitrateKbps: null,
    sourceSampleRateHz: null,
}

type Format = {
    sourceCodec: string | null
    sourceBitrateKbps: number | null
    sourceSampleRateHz: number | null
}

const formats = new WeakMap<object, Format>()
const durations = new WeakMap<object, Promise<number | null>>()

function positive(raw: string | undefined): number | null {
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
}

// One short line per private yt-dlp workdir, written before the first byte.
// Never delay audio waiting for metadata. If playerStart wins, report unknown.
export async function captureSourceAudioQuality(stream: object, dir: string) {
    const format: Format = { ...empty }
    formats.set(stream, format)
    const reading = readSourceLine(format, dir)
    durations.set(stream, reading)
    await reading
}

/** Fills the format in and resolves with the song's length, if yt-dlp has it. */
async function readSourceLine(
    format: Format,
    dir: string,
): Promise<number | null> {
    try {
        const line = await readFile(join(dir, file), 'utf8')
        const [codec, abr, asr, seconds] = line.trim().split('|')
        format.sourceCodec =
            codec &&
            /^(opus|aac|mp4a(?:\.\d+){1,2}|vorbis|mp3|flac|alac|ac3|eac3)$/i.test(
                codec,
            )
                ? codec
                : null
        format.sourceBitrateKbps = positive(abr)
        format.sourceSampleRateHz = positive(asr)
        const length = positive(seconds)
        return length === null ? null : Math.round(length * 1_000)
    } catch {
        // A short-lived child may have cleaned up already.
        return null
    }
}

type TimedTrack = {
    url?: string
    live?: boolean
    duration?: string
    durationMS?: number
}

/**
 * A pasted YouTube link resolves with no details while YouTube blocks the
 * lookup (62 links in the 14 days to 2026-12-23). oEmbed gives the title but
 * no length, and a song without one never has its next song loaded ahead of
 * time. yt-dlp knows the length by the time it streams, so take it from there.
 */
export async function fillUnknownDuration(
    track: TimedTrack,
    stream: object,
): Promise<void> {
    if (track.live || track.durationMS !== 0) return
    const durationMs = await durations.get(stream)
    if (!durationMs) return
    track.duration = Util.buildTimeCode(Util.parseMS(durationMs))
    infoLog({
        message: 'Bridge: track length filled in from yt-dlp',
        data: { url: track.url, durationMs },
    })
}

// Only the winning stream knows the format, including a prewarmed stream.
export function bindSourceAudioQuality(track: object, stream: object) {
    const format = formats.get(stream)
    if (format) formats.set(track, format)
    else formats.delete(track)
}

export function takeSourceAudioQuality(track: object): Format {
    const format = formats.get(track)
    formats.delete(track)
    return { ...(format ?? empty) }
}
