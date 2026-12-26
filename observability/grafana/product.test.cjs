// From the repository root, use an isolated dependency outside the checkout.
// npm install --ignore-scripts --prefix /tmp/lucky-test @electric-sql/pglite@0.3.14
// NODE_PATH=/tmp/lucky-test/node_modules node --test observability/grafana/product.test.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { panels } = require('./dashboards/lucky-produto.json')

test('external Guilds with requests and mature first-hour cohorts', async (t) => {
    const panel = panels.find(
        (p) => p.title === 'Pedidos e retorno no 8º dia (v1)',
    )
    assert.ok(panel, 'missing request cohort panel')
    const sql = panel.targets[0].rawSql.replaceAll('$excluidas', 'internal')
    const db = new PGlite()
    t.after(() => db.close())
    await db.exec(`
        BEGIN;
        SET TIME ZONE 'UTC';
        CREATE TEMP TABLE guilds ("discordId" text, name text);
        CREATE TEMP TABLE guild_membership_events
            ("guildDiscordId" text, "guildName" text, kind text, "occurredAt" timestamp);
        CREATE TEMP TABLE track_history ("guildId" text, "playedAt" timestamp, "isAutoplay" boolean);
        CREATE TEMP TABLE command_events
            ("guildId" text, "occurredAt" timestamp, command text, kind text, outcome text);
    `)
    const row = async () => (await db.query(sql)).rows[0]
    assert.equal((await row())['Retorno (%)'], null)
    await db.exec(`
        INSERT INTO guild_membership_events
        SELECT g, g, 'JOIN', now() - interval '10 days'
        FROM unnest(ARRAY['ok','ok','late','auto','internal','test-lab']) AS g;
        INSERT INTO guild_membership_events VALUES ('new','new','JOIN',now() - interval '2 days');
        INSERT INTO track_history
        SELECT "guildDiscordId", "occurredAt" + interval '1 minute', "guildDiscordId" = 'auto'
        FROM guild_membership_events;
        INSERT INTO track_history VALUES
            ('ok', now() - interval '3 days', false),
            ('late', now() - interval '2 days', false),
            ('auto', now() - interval '3 days', true),
            ('internal', now() - interval '1 day', false),
            ('test-lab', now() - interval '1 day', false);
        INSERT INTO command_events VALUES
            ('ok',now() - interval '1 day','play','slash','ok'),
            ('ok',now() - interval '1 day','play','slash','ok'),
            ('internal',now() - interval '1 day','play','slash','ok'),
            ('late',now() - interval '1 day','play','slash','denied'),
            ('auto',now() - interval '1 day','play','component','ok');
    `)
    const result = await row()
    assert.equal(Number(result['/play ok em 7d']), 1)
    assert.equal(Number(result['Sem autoplay em 7d']), 3)
    assert.equal(Number(result['Entradas elegíveis']), 3)
    assert.equal(Number(result['1ª hora']), 2)
    assert.equal(Number(result['8º dia']), 1)
    assert.equal(Number(result['Retorno (%)']), 50)
})
