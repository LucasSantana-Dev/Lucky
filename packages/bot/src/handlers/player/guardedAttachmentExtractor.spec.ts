import dns from 'node:dns'
import { EventEmitter } from 'node:events'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { PassThrough, Readable } from 'node:stream'
import { Player, QueryType, Util } from 'discord-player'
import type { Track } from 'discord-player'
import { Client } from 'discord.js'
import {
    DIRECT_LINK_HOSTS,
    GuardedAttachmentExtractor,
} from './guardedAttachmentExtractor'
import { createPublicLookup, isPublicAddress } from './publicAddress'

// ESM only, and Jest cannot require it. The extractor uses it for local files.
jest.mock('file-type', () => ({ fromFile: jest.fn() }))

const warnLog = jest.fn()
const debugLog = jest.fn()
jest.mock('@lucky/shared/utils', () => ({
    warnLog: (...args: unknown[]) => warnLog(...args),
    debugLog: (...args: unknown[]) => debugLog(...args),
}))

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void

const servers: http.Server[] = []

async function serve(handler: Handler) {
    const seen = {
        hits: 0,
        closed: 0,
        headers: [] as http.IncomingHttpHeaders[],
    }
    const server = http.createServer((req, res) => {
        seen.hits += 1
        seen.headers.push(req.headers)
        req.socket.once('close', () => (seen.closed += 1))
        handler(req, res)
    })
    servers.push(server)
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as AddressInfo
    return { seen, port, url: `http://127.0.0.1:${port}/song.mp3` }
}

const audio: Handler = (_req, res) => {
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.end('not really audio')
}

const endless: Handler = (_req, res) => {
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.write(Buffer.alloc(1024))
}

const allowLoopback = (address: string) => address === '127.0.0.1'

// The local servers, under every spelling of loopback the tests use.
const LOCAL = ['127.0.0.1', '[::ffff:7f00:1]', 'media.test']
const local = { isAddressAllowed: allowLoopback, allowedHosts: LOCAL }

let player: Player

beforeAll(() => {
    player = new Player(new Client({ intents: [] }), { probeTimeout: 200 })
})

afterEach(() => {
    jest.restoreAllMocks()
})

afterAll(async () => {
    for (const server of servers) {
        server.closeAllConnections()
        server.close()
    }
    await player.destroy()
})

function extractor(options: Record<string, unknown> = {}) {
    return new GuardedAttachmentExtractor(player.extractors, options)
}

function search(
    subject: GuardedAttachmentExtractor,
    query: string,
    extra: Record<string, unknown> = {},
) {
    return subject.handle(query, {
        type: QueryType.ARBITRARY,
        requestedBy: undefined as never,
        ...extra,
    })
}

async function tracksFor(subject: GuardedAttachmentExtractor, query: string) {
    return (await search(subject, query)).tracks.map((track) => track.url)
}

const trackFor = (url: string) =>
    ({ raw: { engine: url, isFile: false } }) as unknown as Track

/** Answers every DNS lookup with the given addresses. */
function answerDns(...addresses: string[]) {
    const records = addresses.map((address) => ({
        address,
        family: address.includes(':') ? 6 : 4,
    }))
    return jest.spyOn(dns, 'lookup').mockImplementation(((
        _host: string,
        options: { all?: boolean },
        callback: (...args: unknown[]) => void,
    ) => {
        if (options.all) return callback(null, records)
        callback(null, records[0].address, records[0].family)
    }) as unknown as typeof dns.lookup)
}

const redirectTo =
    (location: string, status = 302): Handler =>
    (_req, res) => {
        res.writeHead(status, { location })
        res.end()
    }

/** Lists only the given names. Pair it with `answerDns('127.0.0.1')`. */
const only = (...allowedHosts: string[]) =>
    extractor({ isAddressAllowed: allowLoopback, allowedHosts })

async function until(condition: () => boolean) {
    for (let i = 0; i < 100 && !condition(); i++) {
        await new Promise((done) => setTimeout(done, 10))
    }
}

describe('isPublicAddress', () => {
    it.each([
        '0.0.0.0',
        '10.1.2.3',
        '100.64.0.1',
        '100.127.255.255',
        '127.0.0.1',
        '127.255.255.254',
        '169.254.169.254',
        '172.16.0.1',
        '172.31.255.255',
        '192.0.0.8',
        '192.0.2.1',
        '192.88.99.1',
        '192.168.1.1',
        '198.18.0.1',
        '198.19.255.255',
        '198.51.100.1',
        '203.0.113.1',
        '224.0.0.1',
        '240.0.0.1',
        '255.255.255.255',
        '::',
        '::1',
        '::127.0.0.1',
        '::ffff:127.0.0.1',
        '::ffff:7f00:1',
        '::ffff:10.0.0.1',
        '64:ff9b::7f00:1',
        '64:ff9b:1::1',
        '100::1',
        '2001::1',
        '2001:db8::1',
        '2002:7f00:1::1',
        '3fff::1',
        '5f00::1',
        'fc00::1',
        'fd12:3456::1',
        'fe80::1',
        'fe80::1%en0',
        'fec0::1',
        'ff02::1',
        'not-an-address',
    ])('refuses %s', (address) => {
        expect(isPublicAddress(address)).toBe(false)
    })

    it.each([
        '8.8.8.8',
        '93.184.216.34',
        '100.128.0.1',
        '172.32.0.1',
        '2606:4700:4700::1111',
        '2a00:1450:4001:81a::200e',
    ])('allows %s', (address) => {
        expect(isPublicAddress(address)).toBe(true)
    })
})

describe('createPublicLookup', () => {
    function run(all: boolean) {
        return new Promise<unknown[]>((done) => {
            createPublicLookup()('media.test', { all }, (...args: unknown[]) =>
                done(args),
            )
        })
    }

    it('returns the list form for a public host', async () => {
        answerDns('93.184.216.34', '2606:4700:4700::1111')

        await expect(run(true)).resolves.toEqual([
            null,
            [
                { address: '93.184.216.34', family: 4 },
                { address: '2606:4700:4700::1111', family: 6 },
            ],
        ])
    })

    it('returns the single form for a public host', async () => {
        answerDns('93.184.216.34')

        await expect(run(false)).resolves.toEqual([null, '93.184.216.34', 4])
    })

    it.each([true, false])(
        'refuses when any answer is not public (all: %s)',
        async (all) => {
            answerDns('93.184.216.34', '10.0.0.5')

            const [error] = await run(all)

            expect(error).toMatchObject({ code: 'EADDRNOTPUBLIC' })
        },
    )

    it('passes a resolver failure through', async () => {
        jest.spyOn(dns, 'lookup').mockImplementation(((
            _host: string,
            _options: unknown,
            callback: (error: Error) => void,
        ) => callback(new Error('ENOTFOUND'))) as unknown as typeof dns.lookup)

        const [error] = await run(true)

        expect(error).toMatchObject({ message: 'ENOTFOUND' })
    })
})

describe('GuardedAttachmentExtractor.handle', () => {
    it('keeps the identifier of the extractor it replaces', () => {
        expect(GuardedAttachmentExtractor.identifier).toBe(
            'com.discord-player.attachmentextractor',
        )
    })

    it('returns a track for a link on an allowed address', async () => {
        const target = await serve(audio)

        const { tracks } = await search(extractor(local), target.url)

        expect(tracks.map((t) => [t.url, t.title, t.source])).toEqual([
            [target.url, 'song.mp3', 'arbitrary'],
        ])
    })

    it.each([
        '127.0.0.1',
        '127.1',
        '2130706433',
        '0x7f.1',
        '0177.0.0.1',
        '[::ffff:127.0.0.1]',
    ])('does not connect to %s', async (host) => {
        const target = await serve(audio)

        const tracks = await tracksFor(
            extractor({ allowedHosts: LOCAL }),
            `http://${host}:${target.port}/song.mp3`,
        )

        expect(tracks).toEqual([])
        expect(target.seen.hits).toBe(0)
    })

    it('does not connect to a name that resolves to loopback', async () => {
        const target = await serve(audio)
        answerDns('127.0.0.1')

        const tracks = await tracksFor(
            extractor({ allowedHosts: LOCAL }),
            `http://media.test:${target.port}/song.mp3`,
        )

        expect(tracks).toEqual([])
        expect(target.seen.hits).toBe(0)
    })

    it('does not connect when one of several answers is not public', async () => {
        const target = await serve(audio)
        answerDns('127.0.0.1', '10.0.0.5')

        const tracks = await tracksFor(
            extractor(local),
            `http://media.test:${target.port}/song.mp3`,
        )

        expect(tracks).toEqual([])
        expect(target.seen.hits).toBe(0)
    })

    it('does not follow a redirect off the list', async () => {
        const target = await serve(audio)
        const front = await serve(redirectTo(`http://b.test:${target.port}/`))
        answerDns('127.0.0.1')

        const tracks = await tracksFor(
            only('a.test'),
            `http://a.test:${front.port}/song.mp3`,
        )

        expect(tracks).toEqual([])
        expect(front.seen.hits).toBe(1)
        expect(target.seen.hits).toBe(0)
    })

    it.each(['ftp://127.0.0.1/song.mp3', 'file:///etc/hosts', 'not a url'])(
        'returns nothing for %s',
        async (query) => {
            await expect(tracksFor(extractor(), query)).resolves.toEqual([])
        },
    )

    it('does not read local files', async () => {
        const subject = extractor()

        await expect(
            subject.validate(__filename, QueryType.FILE),
        ).resolves.toBe(false)
        const result = await subject.handle(__filename, {
            type: QueryType.FILE,
            requestedBy: undefined as never,
        })
        expect(result.tracks.map((track) => track.url)).toEqual([])
    })

    it('still claims a link', async () => {
        await expect(
            extractor().validate('https://a.test/x.mp3', QueryType.ARBITRARY),
        ).resolves.toBe(true)
    })

    it('gives up on a server that never answers', async () => {
        const target = await serve(() => {})

        const tracks = await tracksFor(
            extractor({ ...local, timeoutMs: 100 }),
            target.url,
        )

        expect(tracks).toEqual([])
        await until(() => target.seen.closed === 1)
        expect(target.seen.closed).toBe(1)
    })

    it('releases the connection after probing an endless file', async () => {
        const target = await serve(endless)

        const tracks = await tracksFor(extractor(local), target.url)

        expect(tracks).toEqual([target.url])
        await until(() => target.seen.closed === 2)
        expect(target.seen.closed).toBe(2)
    })

    it('sends caller headers and leaves only the caller options on the track', async () => {
        const target = await serve(audio)
        const subject = extractor(local)
        const requestOptions = { headers: { 'x-caller': 'yes' } }

        const plain = await search(subject, target.url)
        const custom = await search(subject, target.url, { requestOptions })

        expect(
            target.seen.headers.map((headers) => headers['x-caller']),
        ).toEqual([undefined, undefined, 'yes', 'yes'])
        expect(plain.tracks[0].raw).not.toHaveProperty('requestOptions')
        expect(custom.tracks[0].raw).toMatchObject({ requestOptions })
    })
})

describe('GuardedAttachmentExtractor MP4 layout', () => {
    const subject = () => extractor(local)

    /** Box headers only: enough to tell where the index is. */
    function boxes(...types: string[]) {
        return Buffer.concat(
            types.map((type) => {
                const bytes = Buffer.alloc(16)
                bytes.writeUInt32BE(16, 0)
                bytes.write(type, 4, 'latin1')
                return bytes
            }),
        )
    }

    const media =
        (bytes: Buffer): Handler =>
        (_req, res) => {
            res.writeHead(200, { 'content-type': 'audio/mp4' })
            res.end(bytes)
        }

    it('returns a track when the index comes first', async () => {
        const target = await serve(media(boxes('ftyp', 'moov', 'mdat')))

        await expect(tracksFor(subject(), target.url)).resolves.toEqual([
            target.url,
        ])
    })

    it('refuses a file whose index is at the end, and says why', async () => {
        const target = await serve(media(boxes('ftyp', 'mdat', 'moov')))

        await expect(tracksFor(subject(), target.url)).resolves.toEqual([])
        expect(warnLog).toHaveBeenLastCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    error: 'MP4 index is at the end of the file',
                }),
            }),
        )
    })

    it('releases the connections of a refused file', async () => {
        const target = await serve((_req, res) => {
            res.writeHead(200, { 'content-type': 'audio/mp4' })
            res.write(boxes('ftyp', 'mdat'))
        })

        await expect(tracksFor(subject(), target.url)).resolves.toEqual([])
        await until(() => target.seen.closed === 2)
        expect(target.seen.closed).toBe(2)
    })

    it('refuses the link when the layout cannot be read', async () => {
        const target = await serve((_req, res) => {
            res.writeHead(200, {
                'content-type': 'audio/mp4',
                'content-length': '100',
            })
            res.write('part', () => res.socket?.destroy())
        })

        await expect(tracksFor(subject(), target.url)).resolves.toEqual([])
        expect(target.seen.hits).toBe(1)
    })
})

describe('GuardedAttachmentExtractor logging', () => {
    it('logs a refused link without its path or query', async () => {
        await tracksFor(
            extractor({ allowedHosts: LOCAL }),
            'http://127.0.0.1:9/a.mp3?token=abc',
        )

        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    url: 'http://127.0.0.1:9',
                    code: 'EADDRNOTPUBLIC',
                }),
            }),
        )
    })
})

describe('GuardedAttachmentExtractor.stream', () => {
    const allowed = () => extractor(local)

    async function read(stream: Readable) {
        const chunks: Buffer[] = []
        for await (const chunk of stream) chunks.push(chunk as Buffer)
        return Buffer.concat(chunks).toString()
    }

    it('returns the bytes as a Readable, not the URL', async () => {
        const target = await serve(audio)

        const stream = (await allowed().stream(
            trackFor(target.url),
        )) as unknown as Readable

        expect(stream).toBeInstanceOf(Readable)
        await expect(read(stream)).resolves.toBe('not really audio')
    })

    it('refuses a name whose address changed after handle', async () => {
        const target = await serve(audio)
        const url = `http://media.test:${target.port}/song.mp3`
        const subject = allowed()
        answerDns('127.0.0.1')
        const { tracks } = await search(subject, url)
        answerDns('10.0.0.5')

        await expect(subject.stream(tracks[0])).rejects.toMatchObject({
            code: 'EADDRNOTPUBLIC',
        })
        expect(target.seen.hits).toBe(2)
    })

    it('refuses an internal address literal', async () => {
        const target = await serve(audio)

        await expect(
            extractor({ allowedHosts: LOCAL }).stream(trackFor(target.url)),
        ).rejects.toMatchObject({ code: 'EADDRNOTPUBLIC' })
        expect(target.seen.hits).toBe(0)
    })

    it('does not follow a redirect off the list', async () => {
        const target = await serve(audio)
        const front = await serve(redirectTo(`http://b.test:${target.port}/`))
        answerDns('127.0.0.1')

        await expect(
            only('a.test').stream(
                trackFor(`http://a.test:${front.port}/song.mp3`),
            ),
        ).rejects.toThrow('Host is not a known file host')
        expect(front.seen.hits).toBe(1)
        expect(target.seen.hits).toBe(0)
    })

    it('rejects an error status', async () => {
        const target = await serve((_req, res) => {
            res.writeHead(404)
            res.end()
        })

        await expect(allowed().stream(trackFor(target.url))).rejects.toThrow(
            'HTTP 404',
        )
    })

    it('gives up on a server that never answers', async () => {
        const target = await serve(() => {})
        const subject = extractor({ ...local, timeoutMs: 100 })

        await expect(
            subject.stream(trackFor(target.url)),
        ).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('keeps playing past the connect timeout', async () => {
        const target = await serve((_req, res) => {
            res.writeHead(200)
            res.write('first ')
            setTimeout(() => res.end('second'), 250)
        })
        const subject = extractor({ ...local, timeoutMs: 100 })

        const stream = (await subject.stream(
            trackFor(target.url),
        )) as unknown as Readable

        await expect(read(stream)).resolves.toBe('first second')
    })

    it('releases the socket when the stream is destroyed', async () => {
        const target = await serve(endless)
        const stream = (await allowed().stream(
            trackFor(target.url),
        )) as unknown as Readable

        stream.destroy()

        await until(() => target.seen.closed === 1)
        expect(target.seen.closed).toBe(1)
    })

    // discord-player's FFmpeg stream never emits `close`, only its child exits.
    it('releases the socket when the transcoder process exits', async () => {
        const target = await serve(endless)
        const stream = (await allowed().stream(
            trackFor(target.url),
        )) as unknown as Readable
        const child = new EventEmitter()
        const transcoder = Object.assign(
            new PassThrough({ emitClose: false }),
            {
                process: child,
            },
        )
        stream.pipe(transcoder)

        child.emit('exit')

        await until(() => target.seen.closed === 1)
        expect(target.seen.closed).toBe(1)
    })

    it('releases the socket when a plain destination closes', async () => {
        const target = await serve(endless)
        const stream = (await allowed().stream(
            trackFor(target.url),
        )) as unknown as Readable
        const sink = new PassThrough()
        stream.pipe(sink)

        sink.destroy()

        await until(() => target.seen.closed === 1)
        expect(target.seen.closed).toBe(1)
    })

    // A stream error would leave discord-player's FFmpeg stream unfinished, and
    // the player waiting on a dead track.
    it('ends the stream when the connection drops', async () => {
        let drop = () => {}
        const target = await serve((_req, res) => {
            res.writeHead(200, { 'content-length': '100' })
            res.write('part')
            drop = () => res.socket?.destroy()
        })
        const stream = (await allowed().stream(
            trackFor(target.url),
        )) as unknown as Readable
        stream.once('data', () => drop())

        const chunks: Buffer[] = []
        await new Promise<void>((done, fail) => {
            stream.on('data', (chunk: Buffer) => chunks.push(chunk))
            stream.once('end', done)
            stream.once('error', fail)
        })

        expect(Buffer.concat(chunks).toString()).toBe('part')
        expect(warnLog).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'Attachments: stream dropped',
            }),
        )
    })

    it('throws when the track has no link', async () => {
        await expect(allowed().stream(trackFor(''))).rejects.toThrow(
            'Could not find stream source',
        )
    })
})

describe('GuardedAttachmentExtractor hosts', () => {
    async function read(subject: GuardedAttachmentExtractor, url: string) {
        const stream = (await subject.stream(
            trackFor(url),
        )) as unknown as Readable
        const chunks: Buffer[] = []
        for await (const chunk of stream) chunks.push(chunk as Buffer)
        return Buffer.concat(chunks).toString()
    }

    /** `count` relative redirects, then the file. */
    const hops =
        (count: number, status = 302): Handler =>
        (req, res) => {
            const at = Number(req.url?.match(/hop(\d+)/)?.[1] ?? 0)
            if (at >= count) return audio(req, res)
            redirectTo(`/hop${at + 1}/song.mp3`, status)(req, res)
        }

    it('lists the known file hosts', () => {
        expect(DIRECT_LINK_HOSTS).toEqual([
            'cdn.discordapp.com',
            'media.discordapp.net',
            'archive.org',
            'raw.githubusercontent.com',
        ])
    })

    it.each([
        'a.test',
        'archive.org.evil.test',
        'evilarchive.org',
        'discordapp.com',
        'upload.wikimedia.org',
    ])('never contacts %s by default, in handle or stream', async (host) => {
        const target = await serve(audio)
        const dnsSpy = answerDns('127.0.0.1')
        const url = `http://${host}:${target.port}/song.mp3`
        const subject = extractor({ isAddressAllowed: allowLoopback })

        await expect(tracksFor(subject, url)).resolves.toEqual([])
        await expect(subject.stream(trackFor(url))).rejects.toThrow(
            'Host is not a known file host',
        )

        expect(dnsSpy).not.toHaveBeenCalled()
        expect(target.seen.hits).toBe(0)
        expect(warnLog).toHaveBeenLastCalledWith(
            expect.objectContaining({
                message: 'Attachments: link not fetched',
            }),
        )
    })

    it.each(['cdn.discordapp.com', 'ia800.us.archive.org'])(
        'opens a link on %s by default',
        async (host) => {
            const target = await serve(audio)
            answerDns('127.0.0.1')
            const url = `http://${host}:${target.port}/song.mp3`

            await expect(
                tracksFor(extractor({ isAddressAllowed: allowLoopback }), url),
            ).resolves.toEqual([url])
        },
    )

    it('follows a redirect inside the list and keeps the user link', async () => {
        const node = await serve(audio)
        const front = await serve(
            redirectTo(`http://b.test:${node.port}/0/node-name.mp3`),
        )
        answerDns('127.0.0.1')
        const url = `http://a.test:${front.port}/song.mp3`
        const subject = only('a.test', 'b.test')

        const { tracks } = await search(subject, url)

        expect(
            tracks.map((track) => [
                track.url,
                (track.raw as { engine?: string }).engine,
                track.title,
            ]),
        ).toEqual([[url, url, 'song.mp3']])
        await expect(read(subject, url)).resolves.toBe('not really audio')
    })

    it.each([301, 302, 303, 307, 308])(
        'follows three relative redirects (%s)',
        async (status) => {
            const target = await serve(hops(3, status))
            const subject = extractor(local)

            await expect(tracksFor(subject, target.url)).resolves.toEqual([
                target.url,
            ])
            await expect(read(subject, target.url)).resolves.toBe(
                'not really audio',
            )
        },
    )

    it('refuses a fourth redirect, in handle and stream', async () => {
        const target = await serve(hops(4))
        const subject = extractor(local)

        await expect(tracksFor(subject, target.url)).resolves.toEqual([])
        expect(target.seen.hits).toBe(4)
        await expect(subject.stream(trackFor(target.url))).rejects.toThrow(
            'Too many redirects',
        )
        expect(target.seen.hits).toBe(8)
    })

    it('destroys the body of each redirect', async () => {
        let requests = 0
        const target = await serve((req, res) => {
            if (++requests > 1) return audio(req, res)
            res.writeHead(302, { location: '/next/song.mp3' })
            res.write('a body that never ends')
        })
        const stream = (await extractor(local).stream(
            trackFor(target.url),
        )) as unknown as Readable
        stream.resume()

        await until(() => target.seen.closed === 2)
        expect(target.seen.closed).toBe(2)
    })

    it('refuses a redirect to an internal address on a listed host', async () => {
        const target = await serve(audio)
        const front = await serve(
            redirectTo(`http://[::ffff:127.0.0.1]:${target.port}/song.mp3`),
        )
        const subject = extractor(local)

        await expect(tracksFor(subject, front.url)).resolves.toEqual([])
        await expect(subject.stream(trackFor(front.url))).rejects.toMatchObject(
            { code: 'EADDRNOTPUBLIC' },
        )
        expect(target.seen.hits).toBe(0)
    })

    it('refuses a redirect to a listed name that resolves inside', async () => {
        const front = await serve(redirectTo('http://media.test/song.mp3'))
        answerDns('10.0.0.5')

        await expect(
            extractor(local).stream(trackFor(front.url)),
        ).rejects.toMatchObject({ code: 'EADDRNOTPUBLIC' })
    })

    it('gives all the hops one time limit', async () => {
        const target = await serve((req, res) => {
            setTimeout(() => hops(3)(req, res), 60)
        })

        await expect(
            extractor({ ...local, timeoutMs: 150 }).stream(
                trackFor(target.url),
            ),
        ).rejects.toMatchObject({ name: 'AbortError' })
    })

    it('does not send caller headers to another origin', async () => {
        const node = await serve(audio)
        const front = await serve(
            redirectTo(`http://127.0.0.1:${node.port}/song.mp3`),
        )
        const subject = extractor(local)
        const requestOptions = { headers: { 'x-caller': 'yes' } }

        const { tracks } = await search(subject, front.url, { requestOptions })
        const stream = (await subject.stream(tracks[0])) as unknown as Readable
        stream.destroy()

        const sent = (server: typeof node) =>
            server.seen.headers.map((headers) => headers['x-caller'])
        expect(sent(front)).toEqual(['yes', 'yes'])
        expect(sent(node)).toEqual([undefined, undefined, undefined])
    })

    it('keeps caller headers on a redirect within one origin', async () => {
        const target = await serve(hops(1))

        await extractor(local)
            .stream({
                raw: {
                    engine: target.url,
                    requestOptions: { headers: { 'x-caller': 'yes' } },
                },
            } as unknown as Track)
            .then((stream) => (stream as unknown as Readable).destroy())

        expect(
            target.seen.headers.map((headers) => headers['x-caller']),
        ).toEqual(['yes', 'yes'])
    })

    it.each([
        (url: string) => url.replace('http:', 'HTTP:'),
        (url: string) => ` ${url}`,
    ])('opens and cleans a link written unusually (%#)', async (rewrite) => {
        const target = await serve(audio)
        const url = rewrite(target.url)
        const subject = extractor(local)

        const { tracks } = await search(subject, url)

        expect(
            tracks.map((track) => [
                track.url,
                (track.raw as { engine?: string }).engine,
                track.title,
            ]),
        ).toEqual([[target.url, target.url, 'song.mp3']])
        await expect(read(subject, target.url)).resolves.toBe(
            'not really audio',
        )
    })
})

describe('GuardedAttachmentExtractor track text', () => {
    /** An MP3 that names its own title and artist. */
    function taggedMp3(title: string, artist: string) {
        const frame = (id: string, text: string) => {
            const data = Buffer.from(`\0${text}`, 'latin1')
            const header = Buffer.alloc(10)
            header.write(id)
            header.writeUInt32BE(data.length, 4)
            return Buffer.concat([header, data])
        }
        const frames = Buffer.concat([
            frame('TIT2', title),
            frame('TPE1', artist),
        ])
        const tag = Buffer.from([
            0x49,
            0x44,
            0x33,
            3,
            0,
            0,
            0,
            0,
            0,
            frames.length,
        ])
        const mpeg = Buffer.alloc(417)
        mpeg.set([0xff, 0xfb, 0x90, 0x00])
        return Buffer.concat([tag, frames, ...Array(40).fill(mpeg)])
    }

    /** Names the server on the socket, as TLS does for an https link. */
    function withServerNames() {
        const get = http.get
        jest.spyOn(http, 'get').mockImplementation(((
            url: string | URL,
            options: http.RequestOptions,
            callback: (res: http.IncomingMessage) => void,
        ) =>
            get(url, options, (res) => {
                Object.assign(res.socket, {
                    servername: new URL(url).hostname,
                })
                callback(res)
            })) as typeof http.get)
    }

    async function trackOf(path: string, handler: Handler = audio) {
        const node = await serve(handler)
        const front = await serve(
            redirectTo(
                `http://b.test:${node.port}/node/Can%C3%A7%C3%A3o_2.mp3`,
            ),
        )
        answerDns('127.0.0.1')
        const redirected = path === 'redirect'
        const url = redirected
            ? `http://a.test:${front.port}/Canção_2.mp3`
            : `http://a.test:${node.port}${path}`
        const { tracks } = await search(only('a.test', 'b.test'), url)
        return tracks[0]
    }

    it.each([
        ['/My Song_1.mp3', 'My Song\\_1.mp3'],
        ['/My%20Song_1.mp3', 'My Song\\_1.mp3'],
        ['redirect', 'Canção\\_2.mp3'],
        ['/100%_sure.mp3', '100%\\_sure.mp3'],
        ['/a%0A%0A%23%20big.mp3', 'a # big.mp3'],
        ['/a%00%09%1B%7F%C2%9B%0D%0Ab.mp3', 'a b.mp3'],
        ['/x%E2%80%A8%E2%80%A9y.mp3', 'x y.mp3'],
        ['/%0A%09', 'Audio file'],
    ])('titles the untagged file of %s', async (path, title) => {
        const track = await trackOf(path)

        expect(track.title).toBe(title)
        expect(track.cleanTitle).toBe(Util.cleanTitle(title, 'arbitrary'))
        expect(track.description).toBe(`${title} by ${track.author}`)
    })

    it('shows the host of the user link as author after a redirect', async () => {
        withServerNames()

        const track = await trackOf('redirect')

        expect(track.author).toBe('a.test')
        expect(track.description).toBe(`${track.title} by a.test`)
    })

    it('keeps the title and author a tagged file names', async () => {
        withServerNames()

        const track = await trackOf('redirect', (_req, res) => {
            res.writeHead(200, { 'content-type': 'audio/mpeg' })
            res.end(taggedMp3('Tagged Song', 'Tag Artist'))
        })

        expect([track.title, track.author]).toEqual([
            'Tagged Song',
            'Tag Artist',
        ])
        expect(track.description).toBe('Tagged Song by Tag Artist')
    })
})
