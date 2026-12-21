import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (name) => readFileSync(join(root, name), 'utf8')
const dashboard = JSON.parse(
    read('observability/grafana/dashboards/lucky-negocio.json'),
)
const invites = dashboard.panels
    .flatMap((panel) => panel.targets ?? [])
    .map((target) => target.rawSql ?? '')
    .filter((sql) => sql.includes('invite_clicks'))

test('the invite panels never infer a JOIN or disclose a raw UTM', () => {
    assert.equal(invites.length, 2)
    for (const sql of invites) {
        assert.doesNotMatch(sql, /guild_|referrerHost|utmCampaign|utmContent/i)
        assert.match(sql, /2026-12-20 18:00/)
    }
    assert.match(invites.join(' '), /ELSE 'unknown'/)
})

const pg = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' })
const bin = pg.stdout?.trim()
const available =
    bin &&
    ['pg_ctl', 'initdb', 'psql'].every((name) => existsSync(join(bin, name)))

// A new private socket and no inherited libpq settings. Never use an existing DB.
function queryFixture(input) {
    const dir = mkdtempSync(join(root, '.pg-funnel-'))
    const run = (name, args, sql) =>
        execFileSync(join(bin, name), args, {
            cwd: dir,
            env: { HOME: dir, LC_ALL: 'C' },
            input: sql,
            encoding: 'utf8',
        })
    try {
        run('initdb', [
            '-D',
            dir,
            '-U',
            'fixture',
            '--auth-local=trust',
            '--auth-host=reject',
            '--no-locale',
            '--encoding=UTF8',
            '--no-sync',
        ])
        run('pg_ctl', [
            '-D',
            dir,
            '-l',
            join(dir, 'fixture.log'),
            '-o',
            "-F -h '' -k .",
            '-w',
            'start',
        ])
        try {
            return run(
                'psql',
                [
                    '-X',
                    '-w',
                    '-qAt',
                    '-P',
                    'null=NULL',
                    '-v',
                    'ON_ERROR_STOP=1',
                    '-h',
                    dir,
                    '-U',
                    'fixture',
                    '-d',
                    'postgres',
                ],
                input,
            )
        } finally {
            run('pg_ctl', ['-D', dir, '-w', '-m', 'fast', 'stop'])
        }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

const fixture = String.raw`
CREATE TEMP TABLE guilds ("discordId" text, name text);
CREATE TEMP TABLE guild_membership_events (
    "guildDiscordId" text, "guildName" text, kind text, "occurredAt" timestamp
);
CREATE TEMP TABLE guild_join_sources (
    "guildDiscordId" text PRIMARY KEY, source text, "createdAt" timestamp
);
CREATE TEMP TABLE invite_clicks (
    id text PRIMARY KEY, "guildDiscordId" text, "occurredAt" timestamp,
    "utmSource" text, "utmMedium" text
);
CREATE TEMP TABLE track_history ("guildId" text, "playedAt" timestamp, "isAutoplay" boolean);
INSERT INTO guilds VALUES ('by-name', 'TeSt room');
INSERT INTO guild_membership_events VALUES
    ('one','A','JOIN','2026-12-20 18:02'),
    ('one','A','LEAVE','2026-12-21'),
    ('one','A','JOIN','2026-12-22'),
    ('direct','B','JOIN','2026-12-20 18:02'),
    ('old','C','JOIN','2026-12-20 17:59'),
    ('repeat','D','JOIN','2026-11-22'),
    ('repeat','D','JOIN','2026-12-22'),
    ('new','E','JOIN','2026-11-21'),
    ('new','E','JOIN','2026-12-22'),
    ('share','F','JOIN','2027-01-04 18:02'),
    ('fresh','G','JOIN','2027-01-05 17:01'),
    ('edge','H','JOIN','2027-01-05 18:00'),
    ('excluded','I','JOIN','2026-12-25'),
    ('by-name','J','JOIN','2026-12-25'),
    ('by-event','TEST','JOIN','2026-12-25');
INSERT INTO guild_join_sources VALUES
    ('direct','landing','2026-12-20 18:03'),
    ('old','meta','2026-12-20 18:00'),
    ('new','reddit','2026-11-21'),
    ('fresh','github','2027-01-05 18:00');
INSERT INTO invite_clicks VALUES
    ('1','one','2026-12-20 18:00','top.gg',NULL),
    ('2',NULL,'2026-12-20 18:01:59','github',NULL),
    ('3','old','2026-12-20 17:58','meta',NULL),
    ('4','one','2026-12-21 23:59','topgg',NULL),
    ('5','new','2026-12-21 23:59','GitHub',NULL),
    ('6','share','2027-01-04 18:00','meta','share'),
    ('7',NULL,'2027-01-05 17:59','meta',NULL),
    ('8',NULL,'2026-12-24','untrusted/path',NULL),
    ('9','excluded','2026-12-24 23:59','bot',NULL),
    ('10','by-name','2026-12-24 23:59','bot',NULL),
    ('11','by-event','2026-12-24 23:59','bot',NULL),
    ('12','edge','2027-01-05 18:00','bot',NULL),
    ('13','one','2026-12-20 18:00:30','topgg',NULL),
    ('14','direct','2026-12-20 18:03','github',NULL);
INSERT INTO track_history VALUES
    ('one','2026-12-20 19:02',true),
    ('one','2026-12-27 18:02',false),
    ('one','2026-12-28',false),
    ('direct','2026-12-28',true),
    ('direct','2027-01-03 18:02',false),
    ('new','2026-12-22 01:01',false),
    ('new','2026-12-29',false),
    ('fresh','2027-01-05 17:05',false);
SET TIME ZONE 'Asia/Tokyo';
SET default_transaction_read_only = on;
\set excluded_ids '{excluded}'
\set cut '2027-01-05T15:00:00-03:00'
`

test(
    'acquisition uses linked clicks, counted JOINs and complete observation windows',
    {
        skip: available ? false : 'SKIPPED: local PostgreSQL binaries required',
    },
    () => {
        const report = read('scripts/acquisition-funnel.sql')
        const panels = invites.map((query) =>
            query.replace(
                '$__timeFilter("occurredAt")',
                `"occurredAt" >= '2026-12-08' AND "occurredAt" < '2027-01-05 18:00'`,
            ),
        )
        const rows = queryFixture(fixture + report + panels.join(';') + ';')
            .trim()
            .split('\n')
        // channel, path, clicks, eligible clicks, conversions, %, joins,
        // eligible H1, activated, %, eligible D14, returned, %, activated and returned
        assert.deepEqual(rows, [
            'github|invite|3|3|1|33.3|1|1|0|0.0|1|1|100.0|0',
            'landing|unmeasured|NULL|NULL|NULL|NULL|1|1|0|0.0|1|0|0.0|0',
            'meta|invite|1|0|0|NULL|0|0|0|NULL|0|0|NULL|0',
            'meta|unmeasured|NULL|NULL|NULL|NULL|1|1|0|0.0|1|0|0.0|0',
            'meta_share|invite|1|1|1|100.0|1|1|0|0.0|0|0|NULL|0',
            'no_source|unmeasured|NULL|NULL|NULL|NULL|1|0|0|NULL|0|0|NULL|0',
            'topgg|invite|3|3|1|33.3|1|1|1|100.0|1|1|100.0|1',
            'unknown|invite|1|1|0|0.0|0|0|0|NULL|0|0|NULL|0',
            // The panel only sees GETs. It cannot exclude test Guilds by link.
            '12',
            'bot|3',
            'github|3',
            'topgg|3',
            'meta|1',
            'meta_share|1',
            'unknown|1',
        ])
    },
)
