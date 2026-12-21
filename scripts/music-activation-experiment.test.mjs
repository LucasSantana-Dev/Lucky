import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')
const sql = read('./music-activation-experiment.sql')

test('activation uses the official counted JOIN block', () => {
    const shared = read('./music-first-gates.sql').match(
        /-- BEGIN SHARED counted_joins[\s\S]*?-- END SHARED counted_joins/,
    )[0]
    assert.ok(sql.includes(shared))
})

test('activation counts first actions and outcomes by arm without exporting identifiers', async () => {
    const db = new PGlite('memory://')
    try {
        await db.exec(`
            SET timezone='UTC';
            CREATE TABLE guilds ("discordId" text, name text);
            CREATE TABLE guild_membership_events
                ("guildDiscordId" text, "occurredAt" timestamp, "guildName" text, kind text);
            CREATE TABLE track_history ("guildId" text, "playedAt" timestamp);
            CREATE TABLE command_events
                ("guildId" text, "occurredAt" timestamp, kind text, command text, outcome text);
            CREATE TABLE activation_events
                ("guildDiscordId" text, "occurredAt" timestamp, kind text, reason text);

            -- Synthetic Guilds. 1, 4, 5, 6 are variant. 2 and 3 are control.
            INSERT INTO guild_membership_events
            SELECT (100000000000000000 + n)::text, current_date -
                CASE n WHEN 5 THEN interval '1 hour' WHEN 6 THEN interval '27 days 23 hours'
                       WHEN 7 THEN interval '59 minutes' WHEN 8 THEN interval '28 days'
                       ELSE interval '1 day' END,
                CASE WHEN n=9 THEN 'TEST' ELSE 'Music' END, 'JOIN'
            FROM generate_series(1,12) n;
            INSERT INTO guilds VALUES ('100000000000000010','Testing');
            INSERT INTO guild_membership_events VALUES
                ('100000000000000011',current_date-31,'Music','JOIN'),
                ('100000000000000002',current_date-1+interval '2 hours','Music','JOIN'),
                ('100000000000000001',current_date-1+interval '5 minutes','Music','LEAVE'),
                ('100000000000000003',current_date-1+interval '301 seconds','Music','LEAVE');

            INSERT INTO activation_events VALUES
                ('100000000000000001',current_date-1-interval '1 second','onboarding_delivered','activation:variant'),
                ('100000000000000001',current_date-1,'station_click','play:ok:247'),
                ('100000000000000002',current_date-1,'onboarding_failed','missing_permissions'),
                ('100000000000000002',current_date-1+interval '1 hour','station_click','play:ok'),
                ('100000000000000003',current_date-1,'station_click','play:ok'),
                ('100000000000000004',current_date-1-interval '1 second','station_click','play:ok:247'),
                ('100000000000000004',current_date-1+interval '3601 seconds','station_click','play:ok'),
                ('100000000000000005',current_date,'station_click','play:ok');
            INSERT INTO command_events VALUES
                ('100000000000000001',current_date-1+interval '1 minute','slash','play','ok'),
                ('100000000000000002',current_date-1,'slash','play','error'),
                ('100000000000000003',current_date-1,'slash','play','ok'),
                ('100000000000000004',current_date-1-interval '1 second','slash','play','ok'),
                ('100000000000000005',current_date,'slash','play','ok');
            INSERT INTO track_history VALUES
                ('100000000000000001',current_date-1+interval '1 hour'),
                ('100000000000000003',current_date-1+interval '3601 seconds'),
                ('100000000000000005',current_date);
        `)
        const query = (start, cut) =>
            sql
                .replace(/^\\set ON_ERROR_STOP on$/m, '')
                .replaceAll(":'excluded_ids'", "'{100000000000000012}'")
                .replaceAll(":'start_utc'", start)
                .replaceAll(":'cut_utc'", cut)
        const run = async (start, cut) => {
            const results = await db.exec(query(start, cut))
            return results.find((r) => r.fields.length > 0).rows
        }
        const rows = await run('(current_date-40)', 'current_date')
        assert.deepEqual(rows, [
            {
                arm: 'control',
                entries: 2,
                delivered: 0,
                arm_confirmed: 0,
                delivery_failed: 1,
                no_action: 0,
                station_first: 0,
                play_first: 1,
                tied: 1,
                clicked_247: 0,
                station_ok: 2,
                play_ok: 1,
                ok_without_history: 2,
                history_1h: 0,
                left_5m: 0,
            },
            {
                arm: 'variant',
                entries: 4,
                delivered: 1,
                arm_confirmed: 1,
                delivery_failed: 0,
                no_action: 3,
                station_first: 1,
                play_first: 0,
                tied: 0,
                clicked_247: 1,
                station_ok: 1,
                play_ok: 1,
                ok_without_history: 0,
                history_1h: 1,
                left_5m: 1,
            },
        ])
        // A later start excludes the older no-event Guild without reassigning anyone.
        const later = await run('(current_date-1)', 'current_date')
        assert.deepEqual(later, [
            rows[0],
            { ...rows[1], entries: 3, no_action: 2 },
        ])

        // A historic cutoff must not turn expired history into a failed activation.
        await db.exec(`INSERT INTO guild_membership_events VALUES
            ('100000000000000001',current_date-35,'Music','JOIN')`)
        assert.deepEqual(
            await run('(current_date-40)', '(current_date-32)'),
            [],
        )
    } finally {
        await db.close()
    }
})
