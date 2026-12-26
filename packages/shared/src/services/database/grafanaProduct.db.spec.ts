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
    '../../../../../observability/grafana/dashboards/lucky-produto.json',
)

it('counts external requests and strict day-eight returns among mature first-hour activations', async () => {
    const dashboard = JSON.parse(readFileSync(path, 'utf8')) as {
        panels: Array<{ title: string; targets: Array<{ rawSql: string }> }>
    }
    const panel = dashboard.panels.find(
        (p) => p.title === 'Pedidos e retorno no 8º dia (v1)',
    )
    const sql = panel?.targets[0]?.rawSql.replaceAll('$excluidas', 'internal')
    if (!sql) throw new Error('Missing request cohort query')

    const { empty, result } = await getPrismaClient().$transaction(
        async (tx) => {
            await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`
            // Mirror only columns the Grafana reader can access. No real rows.
            await tx.$executeRaw`CREATE TEMP TABLE guilds ON COMMIT DROP AS
            SELECT "discordId", name FROM public.guilds WITH NO DATA`
            await tx.$executeRaw`CREATE TEMP TABLE guild_membership_events ON COMMIT DROP AS
            SELECT "guildDiscordId", "guildName", kind, "occurredAt" FROM public.guild_membership_events WITH NO DATA`
            await tx.$executeRaw`CREATE TEMP TABLE track_history ON COMMIT DROP AS
            SELECT "guildId", "playedAt", "isAutoplay" FROM public.track_history WITH NO DATA`
            await tx.$executeRaw`CREATE TEMP TABLE command_events ON COMMIT DROP AS
            SELECT "guildId", "occurredAt", command, kind, outcome FROM public.command_events WITH NO DATA`

            // Only the checked-in panel SQL is executed. now() is fixed for the transaction.
            const row = async () =>
                (await tx.$queryRawUnsafe<Record<string, unknown>[]>(sql))[0]
            const empty = await row()
            await tx.$executeRaw`INSERT INTO guild_membership_events
            SELECT g, g, 'JOIN', now() - interval '10 days'
            FROM unnest(ARRAY['ok','ok','late','auto','internal','test-lab']) AS g`
            await tx.$executeRaw`INSERT INTO guild_membership_events VALUES
            ('new','new','JOIN',now() - interval '2 days')`
            await tx.$executeRaw`INSERT INTO track_history
            SELECT "guildDiscordId", "occurredAt" + interval '1 minute', "guildDiscordId" = 'auto'
            FROM guild_membership_events`
            await tx.$executeRaw`INSERT INTO track_history VALUES
            ('ok', now() - interval '3 days', false),
            ('late', now() - interval '2 days', false),
            ('auto', now() - interval '3 days', true),
            ('internal', now() - interval '1 day', false),
            ('test-lab', now() - interval '1 day', false)`
            await tx.$executeRaw`INSERT INTO command_events VALUES
            ('ok',now() - interval '1 day','play','slash','ok'),
            ('ok',now() - interval '1 day','play','slash','ok'),
            ('internal',now() - interval '1 day','play','slash','ok'),
            ('late',now() - interval '1 day','play','slash','denied'),
            ('auto',now() - interval '1 day','play','component','ok')`
            return { empty, result: await row() }
        },
    )
    expect(empty?.['Retorno (%)']).toBeNull()
    expect(result?.['/play ok em 7d']).toBe(1n)
    expect(result?.['Sem autoplay em 7d']).toBe(3n)
    expect(result?.['Entradas elegíveis']).toBe(3n)
    expect(result?.['1ª hora']).toBe(2n)
    expect(result?.['8º dia']).toBe(1n)
    expect(Number(result?.['Retorno (%)'])).toBe(50)
})
