import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Keeps prisma/schema.prisma honest. Two rules, both found broken in the
// database audit of Dec 2026 (docs/architecture/database.md):
//
// 1. Every table that holds a guild id is in GUILD_PURGE_TARGETS or
//    GUILD_PURGE_KEPT_TABLES (DatabaseService.ts). Five tables added in
//    Dec 2026 were in neither, so nobody had decided what happens to their
//    rows when a guild removes the bot.
// 2. Every model is read or written by production code. Seven tables had no
//    code left at all (only the purge list named them). A model with no code
//    must be listed in UNUSED_MODELS with the reason it still exists, and is
//    dropped from that list when its table is dropped.
//
// Pure file parsing: no build, no database.

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(scriptDir, '..')

/** Models with no production code that still have a table, and why. */
export const UNUSED_MODELS = {
    UserPreferences:
        'no code since the panel moved settings to guild_settings; DROP pending',
    GuildSession: 'replaced by music_session_snapshots; DROP pending',
    CustomCommand: 'feature removed; DROP pending',
    StarboardConfig: 'starboard removed; DROP pending',
    StarboardEntry: 'starboard removed; DROP pending',
    StarboardDmSent: 'starboard removed; DROP pending',
    StripeWebhookEvent: 'Stripe webhook removed; DROP pending',
    LiveBoard:
        'its only writer left with the Criativaria removal (#3643); DROP pending',
    GuildForumThread:
        'its only writer left with the Criativaria removal (#3643); DROP pending',
}

const GUILD_ID_FIELDS = ['guildId', 'guildDiscordId']

export function parseModels(schema) {
    const models = []
    const re = /^model (\w+) \{([\s\S]*?)^\}/gm
    let m
    while ((m = re.exec(schema))) {
        const [, name, body] = m
        const map = body.match(/@@map\("(\w+)"\)/)
        const fields = body
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !l.startsWith('//') && !l.startsWith('@@'))
            .map((l) => l.split(/\s+/)[0])
        models.push({
            name,
            table: map ? map[1] : name,
            accessor: name[0].toLowerCase() + name.slice(1),
            fields,
        })
    }
    return models
}

/** Tables named in GUILD_PURGE_TARGETS and GUILD_PURGE_KEPT_TABLES. */
export function parsePurgeTables(databaseServiceSource) {
    return new Set(
        [...databaseServiceSource.matchAll(/table: '(\w+)'/g)].map((x) => x[1]),
    )
}

export function findUncoveredGuildTables(models, purgeTables) {
    return models
        .filter((m) => m.fields.some((f) => GUILD_ID_FIELDS.includes(f)))
        .filter((m) => !purgeTables.has(m.table))
        .map((m) => m.table)
}

/** Drops block and line comments so prose that names a table is not use. */
export function stripComments(source) {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:'"`])\/\/.*$/gm, '$1')
}

const SQL_VERB = /\b(FROM|JOIN|INTO|UPDATE|TABLE)\s+"?(\w+)"?/gi

const CLIENT_CALL = /\.(\w+)\s*\.\s*\w+\s*\(/g

/**
 * True when a source file uses the model: a client call such as
 * `prisma.trackHistory.findMany` or `tx.trackHistory.create`, or raw SQL
 * naming its table. The purge lists (`table: '...', model: '...'`) are not use.
 */
export function usesModel(source, model) {
    const lines = stripComments(source)
        .split('\n')
        .filter((l) => !/table: '\w+'/.test(l) && !/model: '\w+'/.test(l))
        .join('\n')
    for (const [, accessor] of lines.matchAll(CLIENT_CALL)) {
        if (accessor === model.accessor) return true
    }
    for (const [, , table] of lines.matchAll(SQL_VERB)) {
        if (table === model.table) return true
    }
    return false
}

export function checkUsage(models, sources, unused = UNUSED_MODELS) {
    const errors = []
    const names = new Set(models.map((m) => m.name))
    for (const model of models) {
        const used = sources.some((s) => usesModel(s, model))
        if (!used && !unused[model.name]) {
            errors.push(
                `${model.name} (${model.table}) has no production code. Use it, drop it, or add it to UNUSED_MODELS with the reason.`,
            )
        }
        if (used && unused[model.name]) {
            errors.push(
                `${model.name} is in UNUSED_MODELS but production code uses it: take it off the list.`,
            )
        }
    }
    for (const name of Object.keys(unused)) {
        if (!names.has(name)) {
            errors.push(
                `${name} is in UNUSED_MODELS but no longer in the schema: take it off the list.`,
            )
        }
    }
    return errors
}

const isTestFile = (name) =>
    /\.(spec|test)\.(ts|tsx|js|mjs)$/.test(name) || name.endsWith('.d.ts')
const SKIP_DIRS = new Set([
    'node_modules',
    'generated',
    '__tests__',
    'tests',
    'e2e',
    'dist',
])

async function collectSources(dir) {
    const out = []
    let entries
    try {
        entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
        if (error.code === 'ENOENT') return out
        throw error
    }
    for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            if (!SKIP_DIRS.has(entry.name))
                out.push(...(await collectSources(full)))
        } else if (/\.(ts|tsx)$/.test(entry.name) && !isTestFile(entry.name)) {
            out.push(await readFile(full, 'utf8'))
        }
    }
    return out
}

async function main() {
    const schema = await readFile(
        path.join(repoRoot, 'prisma/schema.prisma'),
        'utf8',
    )
    const dbService = await readFile(
        path.join(
            repoRoot,
            'packages/shared/src/services/database/DatabaseService.ts',
        ),
        'utf8',
    )
    const models = parseModels(schema)
    const sources = []
    for (const pkg of ['bot', 'backend', 'shared', 'frontend']) {
        sources.push(
            ...(await collectSources(
                path.join(repoRoot, 'packages', pkg, 'src'),
            )),
        )
    }

    const errors = []
    for (const table of findUncoveredGuildTables(
        models,
        parsePurgeTables(dbService),
    )) {
        errors.push(
            `${table} holds a guild id but is in neither GUILD_PURGE_TARGETS nor GUILD_PURGE_KEPT_TABLES (DatabaseService.ts). Decide what happens to its rows when a guild removes the bot.`,
        )
    }
    errors.push(...checkUsage(models, sources))

    if (errors.length) {
        for (const e of errors) console.error(`✗ ${e}`)
        process.exit(1)
    }
    console.log(
        `✓ ${models.length} models: every one used or listed, every guild table has a purge rule.`,
    )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main()
}
