import { afterAll, expect, it } from '@jest/globals'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
    disconnectPrisma,
    getPrismaClient,
} from '../../utils/database/prismaClient.js'

const { hostname } = new URL(process.env.DATABASE_URL ?? '')
if (!['127.0.0.1', 'localhost', '[::1]'].includes(hostname)) {
    throw new Error('Dashboard contracts require a local database')
}
afterAll(disconnectPrisma)

const path = resolve(
    __dirname,
    '../../../../../observability/grafana/dashboards/lucky-negocio.json',
)
const { panels } = JSON.parse(readFileSync(path, 'utf8')) as {
    panels: Array<{ title: string; targets?: Array<{ rawSql?: string }> }>
}

function query(title: string) {
    const sql = panels.find((p) => p.title === title)?.targets?.[0]?.rawSql
    if (!sql) throw new Error('Missing panel: ' + title)
    return sql
        .replaceAll(
            '$__timeFilter("authorizedAt")',
            `"authorizedAt" BETWEEN '2026-01-01 12:00' AND '2026-01-01 13:00'`,
        )
        .replaceAll('$excluidas', 'internal')
        .replaceAll(
            '$__timeFilter("occurredAt")',
            `"occurredAt" BETWEEN '2026-01-01 12:00' AND '2026-01-01 13:00'`,
        )
}

it('keeps click sources independent of membership events in the selected window', async () => {
    const clicks = query('Cliques em /invite e /api/add por utm_source')
    const daily = query('Entradas e saídas de servidores por dia')
    const total = query('Cliques em /invite e /api/add (período)')
    const result = await getPrismaClient().$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`
        await tx.$executeRaw`CREATE TEMP TABLE guilds ON COMMIT DROP AS
            SELECT "discordId", name FROM public.guilds WITH NO DATA`
        await tx.$executeRaw`CREATE TEMP TABLE guild_membership_events ON COMMIT DROP AS
            SELECT "guildDiscordId", "guildName", kind, "occurredAt" FROM public.guild_membership_events WITH NO DATA`
        await tx.$executeRaw`CREATE TEMP TABLE invite_clicks ON COMMIT DROP AS
            SELECT "utmSource", "occurredAt" FROM public.invite_clicks WITH NO DATA`
        const sample = async () => ({
            sources: await tx.$queryRawUnsafe(clicks),
            total: await tx.$queryRawUnsafe(total),
            daily: await tx.$queryRawUnsafe(daily),
        })
        const empty = await sample()
        await tx.$executeRaw`INSERT INTO invite_clicks VALUES
            ('linkedin','2026-01-01 12:00'), ('outside','2026-01-01 11:59')`
        await tx.$executeRaw`INSERT INTO guild_membership_events VALUES
            ('a','one','JOIN','2026-01-01 12:02'),
            ('b','two','JOIN','2026-01-01 12:03'),
            ('internal','internal','JOIN','2026-01-01 12:01'),
            ('c','Demo test','JOIN','2026-01-01 12:01'),
            ('d','outside','JOIN','2026-01-01 13:01')`
        const shared = await sample()
        await tx.$executeRaw`INSERT INTO invite_clicks VALUES
            ('linkedin','2026-01-01 12:05'), (NULL,'2026-01-01 12:06')`
        return { empty, shared, late: await sample() }
    })
    expect(result.empty).toEqual({
        sources: [],
        daily: [],
        total: [{ Cliques: 0n }],
    })
    expect(result.shared).toEqual({
        sources: [{ 'Origem (utm_source)': 'linkedin', Cliques: 1n }],
        total: [{ Cliques: 1n }],
        daily: [
            {
                time: new Date('2026-01-01T00:00:00Z'),
                Entraram: 2n,
                Saíram: 0n,
            },
        ],
    })
    expect(result.late).toEqual({
        sources: [
            { 'Origem (utm_source)': 'linkedin', Cliques: 2n },
            { 'Origem (utm_source)': 'sem utm', Cliques: 1n },
        ],
        total: [{ Cliques: 3n }],
        daily: result.shared.daily,
    })
})

it('counts v1 registrations and authorizations by their own clocks and separates unversioned coverage', async () => {
    const sql = query('Convites OAuth · cobertura do protocolo v1')
    const rows = await getPrismaClient().$transaction(async (tx) => {
        await tx.$executeRaw`CREATE TEMP TABLE invite_clicks ON COMMIT DROP AS
          SELECT "occurredAt", "attemptVersion", "guildDiscordId", "authorizedAt" FROM public.invite_clicks WITH NO DATA`
        // Legacy link, late insert, older callback, authorization across
        // the left boundary, one across the right, two in-window claims.
        await tx.$executeRaw`INSERT INTO invite_clicks VALUES
          ('2026-01-01 12:02',NULL,'legacy',NULL),
          ('2026-01-01 12:03',1,NULL,NULL),
          ('2026-01-01 12:04',1,'old-writer',NULL),
          ('2026-01-01 11:55',1,'earlier','2026-01-01 12:02'),
          ('2026-01-01 11:59',1,'before','2026-01-01 12:01'),
          ('2026-01-01 12:59',1,'after','2026-01-01 13:01'),
          ('2026-01-01 12:08',1,'same','2026-01-01 12:09'),
          ('2026-01-01 12:10',1,'same','2026-01-01 12:11'),
          ('2026-01-01 12:20',2,'future','2026-01-01 12:21')`
        return tx.$queryRawUnsafe(sql)
    })
    expect(rows).toEqual([
        {
            'Tentativas registradas': 5n,
            'Autorizações vinculadas': 4n,
            'Registros fora da v1': 2n,
        },
    ])
})
