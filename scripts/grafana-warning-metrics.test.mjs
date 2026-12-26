import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const board = (name) =>
    JSON.parse(
        readFileSync(
            new URL(
                `../observability/grafana/dashboards/lucky-${name}.json`,
                import.meta.url,
            ),
            'utf8',
        ),
    )
const panel = (name, title) => {
    const result = board(name).panels.find((entry) => entry.title === title)
    assert.ok(result, `Missing ${title} in ${name}`)
    return result
}

test('WARN count and normalized rate use scoped log lines without inventing zero when logs are absent', () => {
    const start = panel('inicio', 'Avisos nos logs (período)')
    const errors = panel('erros', 'Avisos nos logs')
    const rate = panel('erros', 'Avisos por minuto por serviço')
    const query = start.targets[0].expr
    const matcher = /container_name=~"([^"]+)"/.exec(query)[1]
    const scope = new RegExp(`^(?:${matcher})$`)
    const warning = new RegExp(/\|~ `([^`]+)`/.exec(query)[1])
    for (const service of [
        'lucky-bot',
        'lucky-bot-1',
        'lucky-bot-42',
        'lucky-backend',
        'lucky-render',
    ]) {
        assert.ok(scope.test(service), service)
    }
    for (const service of [
        'lucky-backend-1',
        'lucky-postgres',
        'other-lucky-bot',
        'lucky-bot-staging',
    ]) {
        assert.equal(scope.test(service), false, service)
    }
    assert.ok(warning.test('[WARN] {"msg":"failed"}'))
    assert.ok(warning.test('{"ts":"2026-12-26","level":"warn","msg":"failed"}'))
    assert.equal(warning.test('[INFO] {"msg":"[WARN] fake"}'), false)
    assert.equal(warning.test('[ERROR] {"msg":"failed"}'), false)
    for (const entry of [start, errors]) {
        assert.equal(entry.targets[0].expr, query)
        assert.equal(entry.fieldConfig.defaults.noValue, 'Sem dados de log')
        assert.match(
            query,
            /count_over_time.*\[\$__range\].* or .*count_over_time.*\* 0/,
        )
        assert.doesNotMatch(query, /vector\(0\)/)
    }
    assert.match(
        rate.targets[0].expr,
        /rate\(.*\[\$__auto\].*\* 60.* or .*rate\(.*\* 0/,
    )
    assert.match(rate.description, /por minuto/)
    assert.equal(rate.targets[0].expr.includes(matcher), true)
})

test('Logs service filter includes bot handover replicas and remains scoped to Lucky', () => {
    const logs = board('logs')
    const service = logs.templating.list.find(
        (entry) => entry.name === 'servico',
    )
    const query = panel('logs', 'Linhas de log (mais recentes primeiro)')
        .targets[0].expr
    const [fixed, selected] = [
        ...query.matchAll(/container_name=~"([^"]+)"/g),
    ].map((match) => match[1])
    const scope = new RegExp(`^(?:${fixed})$`)
    const option = /bot\s*:\s*([^,]+)/.exec(service.query)[1]
    const selector = new RegExp(`^(?:${selected.replace('$servico', option)})$`)
    assert.equal(service.allValue, fixed)
    assert.ok(scope.test('lucky-bot-2') && selector.test('lucky-bot-2'))
    assert.equal(
        scope.test('lucky-postgres') && selector.test('lucky-postgres'),
        false,
    )
    assert.equal(
        scope.test('lucky-backend') && selector.test('lucky-backend'),
        false,
    )
    assert.doesNotMatch(query, /servico:raw/)
})

test('each service needs its own log sample to report zero WARN lines', () => {
    const containers = [
        'lucky-bot',
        'lucky-bot-1',
        'lucky-bot-23',
        'lucky-backend',
        'lucky-render',
        'lucky-bot-run-123',
        'lucky-bot-1-run',
        'lucky-bot-staging',
        'lucky-render-1',
        'lucky-backend-1',
        'lucky-backend-run-2',
        'lucky-render-staging',
    ]
    const services = {
        bot: containers.slice(0, 3),
        backend: ['lucky-backend'],
        render: ['lucky-render'],
    }
    const all = panel('erros', 'Avisos nos logs').targets[0].expr
    const matcher = /container_name=~"([^"]+)"/
    const scope = (expr) => new RegExp(`^(?:${matcher.exec(expr)[1]})$`)
    assert.deepEqual(
        containers.filter((name) => scope(all).test(name)),
        Object.values(services).flat(),
    )
    for (const [service, expected] of Object.entries(services)) {
        const stat = panel('erros', `Avisos registrados: ${service}`)
        const [{ expr, queryType }] = stat.targets
        assert.equal(queryType, 'instant')
        assert.equal(stat.fieldConfig.defaults.noValue, 'Sem dados de log')
        assert.deepEqual(
            containers.filter((name) => scope(expr).test(name)),
            expected,
        )
        // The WARN count and the zero fallback must use the same service and window.
        const selector = matcher.exec(expr)[0]
        const filter = /\|~ `[^`]+`/.exec(all)[0]
        assert.equal(
            expr,
            `sum(count_over_time({${selector}} ${filter} [$__range])) or (sum(count_over_time({${selector}} [$__range])) * 0)`,
        )
    }
})

test('the start dashboard prompts readers to check warning coverage', () => {
    const guidance = board('inicio').panels.find((p) => p.type === 'text')
        .options.content
    assert.doesNotMatch(guidance, /tudo verde|nada a fazer/i)
    assert.match(guidance, /avisos.*cobertura.*serviço/i)
})

test('backend logs alone can yield zero errors without proving fleet health', () => {
    for (const stat of [
        panel('inicio', 'Erros nos logs (período)'),
        panel('erros', 'Erros nos logs'),
    ]) {
        const { thresholds, noValue } = stat.fieldConfig.defaults
        assert.equal(thresholds.steps[0].color, '#808080')
        assert.equal(noValue, 'Sem dados de log')
        assert.match(stat.description, /parcial/i)
        assert.deepEqual(
            thresholds.steps.slice(1).map((step) => step.value),
            [1, 20],
        )
    }
})
