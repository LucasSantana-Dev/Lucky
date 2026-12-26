import { afterAll, expect, it } from '@jest/globals'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
    disconnectPrisma,
    getPrismaClient,
} from '../../utils/database/prismaClient.js'

// Run with the existing test:db job on a disposable, migrated PostgreSQL.
const { hostname } = new URL(process.env.DATABASE_URL ?? '')
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
    throw new Error('Dashboard contracts require a local database')
}
afterAll(disconnectPrisma)
const path = resolve(
    __dirname,
    '../../../../../observability/grafana/dashboards/lucky-sistema.json',
)

const dashboard = JSON.parse(readFileSync(path, 'utf8')) as {
    panels: Array<{
        title: string
        targets: Array<{ rawSql?: string; expr?: string; instant?: boolean }>
        fieldConfig: { defaults: { noValue?: string } }
    }>
}
function panel(title: string) {
    const p = dashboard.panels.find((item) => item.title === title)
    if (!p) throw new Error('Missing dashboard panel: ' + title)
    return p
}

it('distinguishes no data, zero errors and a rejected command write', async () => {
    const sql = panel('Comandos gravados (v1)').targets[0]?.rawSql?.replace(
        '$__timeFilter("occurredAt")',
        `"occurredAt" BETWEEN now() - interval '1 day' AND now()`,
    )
    if (!sql) throw new Error('Missing command query')

    const { empty, zero, partial } = await getPrismaClient().$transaction(
        async (tx) => {
            await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`
            await tx.$executeRaw`CREATE TEMP TABLE command_events ON COMMIT DROP AS
            SELECT "occurredAt", outcome FROM public.command_events WITH NO DATA`
            // Only the checked-in panel SQL is executed.
            const sample = async () =>
                (await tx.$queryRawUnsafe<Record<string, unknown>[]>(sql))[0]
            // occurredAt is timestamp(3). A write at now() can round past the
            // microsecond upper bound. Keep fixtures on both sides and inside.
            await tx.$executeRaw`INSERT INTO command_events VALUES
            (now() - interval '2 days','error'), (now() + interval '1 hour','error')`
            const empty = await sample()
            await tx.$executeRaw`INSERT INTO command_events VALUES
            (now() - interval '1 hour','ok'), (now() - interval '1 hour','ok'),
            (now() - interval '1 hour','user_error'), (now() - interval '1 hour','user_error')`
            const zero = await sample()
            await tx.$executeRaw`INSERT INTO command_events VALUES (now() - interval '1 hour','error')`

            // Reject the sixth write in PostgreSQL. Keep earlier batches visible
            // within the transaction and let unrelated database errors fail the test.
            await tx.$executeRaw`ALTER TABLE command_events ADD CONSTRAINT reject_batch
            CHECK (outcome <> 'error') NOT VALID`
            await tx.$executeRaw`DO $$
            BEGIN
                INSERT INTO command_events VALUES (now() - interval '1 hour','error');
                RAISE EXCEPTION 'Expected the failed batch to be rejected';
            EXCEPTION WHEN check_violation THEN NULL;
            END $$`
            return { empty, zero, partial: await sample() }
        },
    )
    expect(empty?.['Erro (%)']).toBeNull()
    expect(zero?.['Gravados']).toBe(4n)
    expect(zero?.['Erro (%)']?.toString()).toBe('0')
    expect(partial?.['Gravados']).toBe(5n)
    expect(partial?.['Erros']).toBe(1n)
    expect(Number(partial?.['Erro (%)'])).toBe(20)
})

it('keeps missing counter series unknown across the selected range', () => {
    const counters = [
        ['Comandos no bot (estimativa)', 'lucky_bot_commands_total'],
        ['Erros no bot (%)', 'lucky_bot_commands_total'],
        ['Descartes sinalizados', 'lucky_bot_command_events_dropped_total'],
    ] as const
    for (const [title, metric] of counters) {
        const p = panel(title)
        const target = p.targets[0]
        expect(target?.instant).toBe(true)
        expect(target?.expr).toContain(metric)
        expect(target?.expr).toMatch(/increase\(.+\[\$__range\]\)/)
        expect(target?.expr).not.toMatch(/vector\(0\)/)
        expect(p.fieldConfig.defaults.noValue).toBe('sem amostra')
    }
    expect(panel('Erros no bot (%)').targets[0]?.expr).toContain(
        'outcome="error"',
    )
})
