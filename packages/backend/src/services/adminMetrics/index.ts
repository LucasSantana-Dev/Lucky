import type { AdminPeriod, AdminScope } from '@lucky/shared/constants'
import { getPrismaClient } from '@lucky/shared/utils'
import { cached } from './cache'
import { buildAcquisition } from './acquisition'
import { buildCommands } from './commands'
import { buildOverview } from './overview'
import { buildServerDetail } from './serverDetail'
import { buildServers } from './servers'
import { buildSystem } from './system'

export { parseAdminQuery } from './schemas'
export { resetAdminMetricsCacheForTests } from './cache'

// Each builder takes `now` so a cache miss stamps its own window.
const key = (name: string, period: AdminPeriod, scope: AdminScope, id = '') =>
    `${name}|${period}|${scope}|${id}`

export const adminMetrics = {
    overview: (period: AdminPeriod, scope: AdminScope) =>
        cached(key('overview', period, scope), () =>
            buildOverview(getPrismaClient(), period, scope, new Date()),
        ),
    servers: (period: AdminPeriod, scope: AdminScope) =>
        cached(key('servers', period, scope), () =>
            buildServers(getPrismaClient(), period, scope, new Date()),
        ),
    serverDetail: (guildId: string, period: AdminPeriod, scope: AdminScope) =>
        cached(key('server', period, scope, guildId), () =>
            buildServerDetail(
                getPrismaClient(),
                guildId,
                period,
                scope,
                new Date(),
            ),
        ),
    commands: (period: AdminPeriod, scope: AdminScope) =>
        cached(key('commands', period, scope), () =>
            buildCommands(getPrismaClient(), period, scope, new Date()),
        ),
    acquisition: (period: AdminPeriod, scope: AdminScope) =>
        cached(key('acquisition', period, scope), () =>
            buildAcquisition(getPrismaClient(), period, scope, new Date()),
        ),
    system: () =>
        cached('system', () => buildSystem(getPrismaClient(), new Date())),
}
