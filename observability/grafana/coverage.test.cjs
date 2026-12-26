// npm install --ignore-scripts --prefix /tmp/lucky-test @electric-sql/pglite@0.3.14
// NODE_PATH=/tmp/lucky-test/node_modules node --test observability/grafana/coverage.test.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { PGlite } = require('@electric-sql/pglite')
const { panels } = require('./dashboards/lucky-sistema.json')

function panel(title) {
    const found = panels.find((p) => p.title === title)
    assert.ok(found, title)
    return found
}

test('empty, complete and partial command samples in the provisioned dashboard', async (t) => {
    const target = panel('Comandos gravados (v1)').targets[0]
    const db = new PGlite()
    t.after(() => db.close())
    await db.exec(`
        CREATE TEMP TABLE command_events ("occurredAt" timestamp default now(), outcome text);
        INSERT INTO command_events VALUES (now() - interval '2 days', 'error');
    `)
    const sql = target.rawSql.replace(
        '$__timeFilter("occurredAt")',
        '"occurredAt" BETWEEN now() - interval \'1 day\' AND now()',
    )
    const sample = async () => (await db.query(sql)).rows[0]
    assert.equal((await sample())['Erro (%)'], null)
    await db.exec(
        "INSERT INTO command_events(outcome) VALUES ('ok'), ('ok'), ('user_error'), ('user_error')",
    )
    assert.equal(Number((await sample())['Erro (%)']), 0)
    await db.exec("INSERT INTO command_events(outcome) VALUES ('error')")
    const partial = await sample()
    assert.equal(Number(partial['Gravados']), 5)
    assert.equal(Number(partial['Erros']), 1)
    assert.equal(Number(partial['Erro (%)']), 20)
})

test('counter panels preserve missing series and compare the selected range', () => {
    const counters = [
        ['Comandos no bot (estimativa)', 'lucky_bot_commands_total'],
        ['Erros no bot (%)', 'lucky_bot_commands_total'],
        ['Descartes sinalizados', 'lucky_bot_command_events_dropped_total'],
    ]
    for (const [title, metric] of counters) {
        const p = panel(title)
        const target = p.targets[0]
        assert.equal(target.instant, true)
        assert.ok(target.expr.includes(metric))
        assert.match(target.expr, /increase\(.+\[\$__range\]\)/)
        assert.doesNotMatch(target.expr, /vector\(0\)/)
        assert.equal(p.fieldConfig.defaults.noValue, 'sem amostra')
    }
    assert.match(panel('Erros no bot (%)').targets[0].expr, /outcome="error"/)
})
