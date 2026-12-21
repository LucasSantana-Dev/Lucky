import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8')

test('retention keeps mature Guilds without a recap and separates coverage, opt-outs and manual returns', async () => {
    const sql = read('./music-retention-experiment.sql')
    const gates = read('./music-first-gates.sql')
    const shared = gates.match(
        /-- BEGIN SHARED counted_joins[\s\S]*?-- END SHARED counted_joins/,
    )[0]
    assert.ok(sql.includes(shared))
    const query = sql
        .replaceAll(":'excluded_ids'", "'{100000000000000007}'")
        .replaceAll(":'experiment_start'", "'2027-01-01 00:00:00+00'")
        .replaceAll(":'cut'", "'2027-01-16 00:00:00+00'")

    // Synthetic snowflakes. 1, 2 and 6 are variant, 4 and 8 are control.
    const db = new PGlite('memory://')
    try {
        await db.exec(`
            CREATE TABLE guilds ("discordId" text, name text);
            CREATE TABLE guild_membership_events
                ("guildDiscordId" text, "occurredAt" timestamp, "guildName" text, kind text);
            CREATE TABLE track_history ("guildId" text, "playedAt" timestamp, "isAutoplay" bool);
            CREATE TABLE command_events ("guildId" text, "occurredAt" timestamp);
            CREATE TABLE activation_events ("guildDiscordId" text, "occurredAt" timestamp, kind text, reason text);

            INSERT INTO guild_membership_events
            SELECT (100000000000000000 + n)::text, timestamp '2027-01-01' +
                CASE n WHEN 3 THEN interval '-1 second' WHEN 5 THEN interval '1 day 1 second'
                       WHEN 8 THEN interval '1 day' ELSE interval '0' END,
                CASE WHEN n = 9 THEN 'TEST' ELSE 'Music' END, 'JOIN'
            FROM generate_series(1,12) n;
            INSERT INTO guilds VALUES ('100000000000000010', 'Testing');
            INSERT INTO track_history
            SELECT "guildDiscordId", "occurredAt" +
                CASE WHEN right("guildDiscordId",2) = '06' THEN interval '1 hour 1 second'
                     ELSE interval '1 hour' END, true
            FROM guild_membership_events;
            -- Deduplicate against previous joins even outside the cohort.
            INSERT INTO guild_membership_events VALUES
                ('100000000000000011','2026-12-02','Music','JOIN'),
                ('100000000000000012','2026-12-30','Music','JOIN'),
                ('100000000000000002','2027-01-01 12:00','Music','JOIN'),
                ('100000000000000006','2027-01-01 00:05','Music','LEAVE'),
                ('100000000000000004','2027-01-01 00:05:01','Music','LEAVE'),
                ('100000000000000008','2027-01-02 00:01','Music','LEAVE'),
                ('100000000000000008','2027-01-02 00:02','Music','LEAVE');
            INSERT INTO command_events VALUES
                ('100000000000000006','2027-01-15 12:00');

            INSERT INTO track_history VALUES
                ('100000000000000001','2027-01-02',false),
                ('100000000000000001','2027-01-03',false),
                ('100000000000000001','2027-01-08',true),
                ('100000000000000002','2027-01-08',false),
                ('100000000000000004','2027-01-15',false),
                ('100000000000000008','2027-01-02 23:59',false),
                ('100000000000000008','2027-01-15 23:59',false);
            INSERT INTO activation_events VALUES
                ('100000000000000001','2027-01-04','recap_posted','week:retention:variant'),
                ('100000000000000001','2027-01-11','recap_posted','week:retention:variant'),
                ('100000000000000001','2027-01-12','recap_disabled','card'),
                ('100000000000000002','2027-01-05','recap_posted','year'),
                ('100000000000000002','2027-01-06','recap_disabled','send_refused'),
                ('100000000000000004','2027-01-08','recap_posted','week:retention:control'),
                ('100000000000000004','2027-01-15','recap_disabled','dashboard'),
                ('100000000000000008','2027-01-05','recap_posted','week'),
                ('100000000000000008','2027-01-06','recap_disabled','channel_unusable');
        `)
        const result = await db.exec(query)
        const rows = result.find((r) => r.rows.length > 0).rows
        assert.deepEqual(rows, [
            {
                arm: 'control',
                mature_joins: 2,
                heard_1h: 2,
                left_5m: 1,
                active_d8: 2,
                eligible: 2,
                manual_d2_7: 0,
                manual_d8_14: 1,
                weekly_recap: 2,
                no_weekly_recap: 0,
                assigned_recap: 1,
                assigned_before_d8: 0,
                opt_out: 0,
            },
            {
                arm: 'variant',
                mature_joins: 3,
                heard_1h: 2,
                left_5m: 1,
                active_d8: 3,
                eligible: 2,
                manual_d2_7: 1,
                manual_d8_14: 1,
                weekly_recap: 1,
                no_weekly_recap: 1,
                assigned_recap: 1,
                assigned_before_d8: 1,
                opt_out: 1,
            },
        ])
        // Another cut: the 28-day boundary is exclusive, 14 days inclusive.
        // No eligible H1 in either arm. One Guild returns only via command.
        await db.exec(`
            INSERT INTO guild_membership_events VALUES
                ('100000000000000001','2027-02-01','Music','JOIN'),
                ('100000000000000002','2027-02-01 00:00:01','Music','JOIN'),
                ('100000000000000004','2027-02-15','Music','JOIN'),
                ('100000000000000004','2027-02-15 00:02','Music','LEAVE');
            INSERT INTO command_events VALUES
                ('100000000000000002','2027-02-08 00:00:01'),
                ('100000000000000004','2027-02-21 23:59:59'),
                ('100000000000000004','2027-03-01');
            INSERT INTO track_history VALUES
                ('100000000000000004','2027-02-16',false),
                ('100000000000000004','2027-03-01',false);
            INSERT INTO activation_events VALUES
                ('100000000000000004','2027-02-20','recap_posted','week:retention:control'),
                ('100000000000000004','2027-02-21','recap_disabled','command');
        `)
        const later = await db.exec(query.replace('2027-01-16', '2027-03-01'))
        const noH1 = {
            mature_joins: 1,
            heard_1h: 0,
            eligible: 0,
            manual_d2_7: 0,
            manual_d8_14: 0,
            weekly_recap: 0,
            no_weekly_recap: 0,
            assigned_recap: 0,
            assigned_before_d8: 0,
            opt_out: 0,
        }
        assert.deepEqual(later.find((r) => r.rows.length > 0).rows, [
            { arm: 'control', ...noH1, left_5m: 1, active_d8: 0 },
            { arm: 'variant', ...noH1, left_5m: 0, active_d8: 1 },
        ])
    } finally {
        await db.close()
    }
})
