import fs from 'node:fs'
import path from 'node:path'

// /play searches YouTube with QueryType.YOUTUBE_SEARCH (the Deezer catalog
// path and the YouTube fallback arm). discord-player only hands a query to
// an extractor whose validate() accepts it. discord-player-youtubei 3.1.4
// accepts text only for AUTO, AUTO_SEARCH and ARBITRARY, so every
// YOUTUBE_SEARCH came back empty and /play fell to SoundCloud, where fan
// remixes and covers played under the original's name (13/12 to 15/12).
// This runs the installed validate() against the query types /play uses.

function findPackageDir(name: string, fromDir: string): string {
    let dir = fromDir
    while (true) {
        const candidate = path.join(dir, 'node_modules', name, 'package.json')
        if (fs.existsSync(candidate)) return path.dirname(candidate)
        const parent = path.dirname(dir)
        if (parent === dir) throw new Error(`${name} is not installed`)
        dir = parent
    }
}

type Validate = (query: unknown, type: string) => Promise<boolean>

const QUERY_TYPE = {
    AUTO: 'auto',
    AUTO_SEARCH: 'autoSearch',
    ARBITRARY: 'arbitrary',
    YOUTUBE_SEARCH: 'youtubeSearch',
}

/** Rebuilds the extractor's validate() from its built source. */
function loadValidate(source: string): Validate {
    const match = /async validate\((\w+), (\w+)\) \{([\s\S]*?)\n\t\}/.exec(
        source,
    )
    if (!match) throw new Error('validate() not found in the extractor')
    const [, queryArg, typeArg, body] = match
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const build = new Function(
        'discord_player',
        'isUrl',
        'YOUTUBE_REGEX',
        `return async function validate(${queryArg}, ${typeArg}) {${body}\n}`,
    ) as (...deps: unknown[]) => Validate
    return build(
        { QueryType: QUERY_TYPE },
        (value: string) => /^https?:\/\//i.test(value),
        /youtu\.?be/i,
    )
}

describe('loadValidate', () => {
    it('reads a validate() that takes any string', async () => {
        const validate = loadValidate(
            'class X {\n\tasync validate(query, _type) {\n\t\tif (typeof query !== "string") return false;\n\t\treturn true;\n\t}\n}',
        )
        await expect(
            validate('Sade Young Lion', QUERY_TYPE.YOUTUBE_SEARCH),
        ).resolves.toBe(true)
    })

    it('reads a validate() that drops YOUTUBE_SEARCH (3.1.4)', async () => {
        const validate = loadValidate(
            'class X {\n\tasync validate(query, type) {\n\t\tif (typeof query !== "string" || !query.length) return false;\n\t\tif (isUrl(query)) return YOUTUBE_REGEX.test(query);\n\t\treturn [\n\t\t\tdiscord_player.QueryType.AUTO,\n\t\t\tdiscord_player.QueryType.AUTO_SEARCH,\n\t\t\tdiscord_player.QueryType.ARBITRARY\n\t\t].some((t) => t === type);\n\t}\n}',
        )
        await expect(
            validate('Sade Young Lion', QUERY_TYPE.YOUTUBE_SEARCH),
        ).resolves.toBe(false)
    })
})

describe('installed discord-player-youtubei', () => {
    it('accepts a YOUTUBE_SEARCH text query', async () => {
        const dir = findPackageDir('discord-player-youtubei', __dirname)
        const source = fs.readFileSync(
            path.join(dir, 'dist', 'index.cjs'),
            'utf8',
        )
        const validate = loadValidate(source)
        await expect(
            validate('Sade Young Lion', QUERY_TYPE.YOUTUBE_SEARCH),
        ).resolves.toBe(true)
    })
})
