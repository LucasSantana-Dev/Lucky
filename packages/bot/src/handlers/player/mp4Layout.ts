const SCAN_LIMIT = 64 * 1024

/**
 * True for an ISO media file (MP4, M4A) whose audio comes before its index.
 * FFmpeg reads attachments from a pipe, cannot seek back and plays nothing.
 * Reads the top-level box headers only, and no further than the answer.
 */
export async function hasIndexAtEnd(
    chunks: AsyncIterable<Buffer>,
): Promise<boolean> {
    let head = Buffer.alloc(0)
    let at = 0
    for await (const chunk of chunks) {
        head = Buffer.concat([head, chunk])
        while (head.length >= at + 8) {
            const type = head.toString('latin1', at + 4, at + 8)
            if (at === 0 && type !== 'ftyp') return false
            if (type === 'moov') return false
            if (type === 'mdat') return true
            let size = head.readUInt32BE(at)
            if (size === 1) {
                if (head.length < at + 16) break
                size = Number(head.readBigUInt64BE(at + 8))
            }
            // 0 means "to the end of the file": nothing left to walk.
            if (size < 8) return false
            at += size
        }
        if (head.length >= SCAN_LIMIT) return false
    }
    return false
}
