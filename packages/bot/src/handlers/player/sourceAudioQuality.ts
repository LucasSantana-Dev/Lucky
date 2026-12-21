import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const file = 'source-audio.txt'
export const audioFormatArgs = [
    '--print-to-file',
    'before_dl:%(acodec).32s|%(abr).16s|%(asr).16s',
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

function positive(raw: string | undefined): number | null {
    const value = Number(raw)
    return Number.isFinite(value) && value > 0 ? value : null
}

// One short line per private yt-dlp workdir, written before the first byte.
// Never delay audio waiting for metadata. If playerStart wins, report unknown.
export async function captureSourceAudioQuality(stream: object, dir: string) {
    const format: Format = { ...empty }
    formats.set(stream, format)
    try {
        const line = await readFile(join(dir, file), 'utf8')
        const [codec, abr, asr] = line.trim().split('|')
        format.sourceCodec =
            codec &&
            /^(opus|aac|mp4a(?:\.\d+){1,2}|vorbis|mp3|flac|alac|ac3|eac3)$/i.test(
                codec,
            )
                ? codec
                : null
        format.sourceBitrateKbps = positive(abr)
        format.sourceSampleRateHz = positive(asr)
    } catch {
        // A short-lived child may have cleaned up already.
    }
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
