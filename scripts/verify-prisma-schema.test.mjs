import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    checkUsage,
    findUndocumentedTables,
    findUncoveredGuildTables,
    parseModels,
    parsePurgeTables,
    usesModel,
} from './verify-prisma-schema.mjs'

const schema = `
model TrackHistory {
  id      String @id
  guildId String
  // a comment
  @@index([guildId])
  @@map("track_history")
}

model DjWeekAward {
  id      String @id
  guildId String
  @@map("dj_week_awards")
}

model InviteClick {
  id             String  @id
  guildDiscordId String?
  @@map("invite_clicks")
}

model User {
  id String @id
  @@map("users")
}
`

test('parseModels reads name, table, accessor and fields', () => {
    const [th] = parseModels(schema)
    assert.equal(th.name, 'TrackHistory')
    assert.equal(th.table, 'track_history')
    assert.equal(th.accessor, 'trackHistory')
    assert.deepEqual(th.fields, ['id', 'guildId'])
})

test('a guild table outside both purge lists is reported, covered ones are not', () => {
    const purge = parsePurgeTables(
        "{ table: 'track_history', model: 'trackHistory' },\n{ table: 'invite_clicks', reason: 'x' }",
    )
    assert.deepEqual(findUncoveredGuildTables(parseModels(schema), purge), [
        'dj_week_awards',
    ])
})

test('usesModel counts client calls and raw SQL, not the purge list', () => {
    const [th] = parseModels(schema)
    assert.equal(usesModel('await prisma.trackHistory.findMany({})', th), true)
    assert.equal(
        usesModel('await getPrisma().trackHistory\n  .create({})', th),
        true,
    )
    assert.equal(
        usesModel('db.$queryRaw`SELECT 1 FROM track_history`', th),
        true,
    )
    assert.equal(
        usesModel('db.$queryRaw`SELECT 1 FROM "track_history" t`', th),
        true,
    )
    assert.equal(
        usesModel("    { table: 'track_history', model: 'trackHistory' },", th),
        false,
    )
    assert.equal(usesModel('const trackHistory = []', th), false)
    assert.equal(usesModel('// read from track_history later', th), false)
    assert.equal(usesModel('/* prisma.trackHistory.create() */', th), false)
    assert.equal(
        usesModel("fetch('https://x.dev') // then\nFROM track_history", th),
        true,
    )
})

test('checkUsage fails an unused model unless listed, and a stale list entry', () => {
    const models = parseModels(schema)
    const sources = [
        'prisma.trackHistory.create()',
        'prisma.djWeekAward.upsert()',
        'prisma.inviteClick.create()',
    ]
    assert.equal(checkUsage(models, sources, {}).length, 1)
    assert.match(checkUsage(models, sources, {})[0], /^User \(users\)/)
    assert.deepEqual(checkUsage(models, sources, { User: 'drop pending' }), [])
    assert.match(
        checkUsage(models, [...sources, 'prisma.user.findMany()'], {
            User: 'drop pending',
        })[0],
        /production code uses it/,
    )
    assert.match(
        checkUsage(models, [...sources, 'prisma.user.findMany()'], {
            Gone: 'dropped',
        })[0],
        /no longer in the schema/,
    )
})

test('findUndocumentedTables reports tables the page does not name', () => {
    const doc = 'rows: `track_history`, `dj_week_awards`, users'
    assert.deepEqual(findUndocumentedTables(parseModels(schema), doc), [
        'invite_clicks',
        'users',
    ])
})
