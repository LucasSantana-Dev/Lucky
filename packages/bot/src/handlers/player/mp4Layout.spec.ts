import { Readable } from 'node:stream'
import { hasIndexAtEnd } from './mp4Layout'

function box(type: string, body = 0): Buffer {
    const bytes = Buffer.alloc(8 + body)
    bytes.writeUInt32BE(bytes.length, 0)
    bytes.write(type, 4, 'latin1')
    return bytes
}

/** A box whose size is in the 64-bit field after the type. */
function largeBox(type: string, body: number): Buffer {
    const bytes = Buffer.alloc(16 + body)
    bytes.writeUInt32BE(1, 0)
    bytes.write(type, 4, 'latin1')
    bytes.writeBigUInt64BE(BigInt(bytes.length), 8)
    return bytes
}

const file = (...boxes: Buffer[]) => Buffer.concat(boxes)
const scan = (...chunks: Buffer[]) => hasIndexAtEnd(Readable.from(chunks))
const ftyp = box('ftyp', 16)

describe('hasIndexAtEnd', () => {
    it('is false when moov comes first', async () => {
        await expect(
            scan(file(ftyp, box('moov', 40), box('mdat', 40))),
        ).resolves.toBe(false)
    })

    it('is true when mdat comes first', async () => {
        await expect(
            scan(file(ftyp, box('mdat', 40), box('moov', 40))),
        ).resolves.toBe(true)
    })

    it.each(['free', 'wide'])('walks past a %s box', async (type) => {
        await expect(
            scan(file(ftyp, box(type, 12), box('mdat', 4))),
        ).resolves.toBe(true)
    })

    it('reads a 64-bit box size', async () => {
        await expect(
            scan(file(ftyp, largeBox('free', 24), box('mdat', 4))),
        ).resolves.toBe(true)
    })

    it('puts together headers split across chunks', async () => {
        const bytes = file(ftyp, largeBox('free', 3), box('mdat', 4))
        const oneByOne = [...bytes].map((byte) => Buffer.from([byte]))

        await expect(scan(...oneByOne)).resolves.toBe(true)
    })

    it.each([
        ['not an ISO file', file(box('junk', 8), box('mdat', 40))],
        ['a file shorter than a header', Buffer.from('ab')],
        ['a box size that cannot be walked', file(ftyp, Buffer.alloc(8))],
    ])('is false for %s', async (_name, bytes) => {
        await expect(scan(bytes)).resolves.toBe(false)
    })

    it.each([
        ['another file', Buffer.alloc(8)],
        ['moov', file(ftyp, box('moov'))],
        ['mdat', file(ftyp, box('mdat'))],
        ['the byte cap', file(ftyp, box('free', 100_000)).subarray(0, 70_000)],
    ])('stops reading at %s', async (_name, start) => {
        let pulled = 0
        async function* endless() {
            yield start
            while (pulled < 3) {
                pulled += 1
                yield box('mdat')
            }
        }

        await hasIndexAtEnd(endless())

        expect(pulled).toBe(0)
    })
})
