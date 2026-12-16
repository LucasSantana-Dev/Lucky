import DataLoader from 'dataloader'
import { GraphQLError } from 'graphql'
import type { Request } from 'express'
import type { ModuleKey } from '@lucky/shared/services'
import { sessionService, type SessionData } from '../services/SessionService'
import {
    guildAccessService,
    type AuthorizedGuild,
    type GuildAccessContext,
} from '../services/GuildAccessService'
import { memberDisplayService } from '../services/MemberDisplayService'

export interface GraphqlContext {
    /** The signed-in session, or an UNAUTHENTICATED error. */
    requireSession(): Promise<SessionData>
    /**
     * The same per-server RBAC check the REST guards run
     * (requireGuildModuleAccess): view access to `module` in `guildId`.
     * FORBIDDEN when the user has no access, so a resolver never reads
     * a server's data before this passes.
     */
    requireGuildView(guildId: string, module: ModuleKey): Promise<void>
    authorizedGuilds(): Promise<AuthorizedGuild[]>
    /** Member display names, batched and de-duplicated per request. */
    memberName: DataLoader<string, string | null>
}

const memberKey = (guildId: string, userId: string) => `${guildId}:${userId}`
export { memberKey }

export function createContext(req: Request): GraphqlContext {
    let session: Promise<SessionData> | null = null
    let guilds: Promise<AuthorizedGuild[]> | null = null

    const requireSession = () => {
        session ??= (async () => {
            const sessionId = req.sessionID
            const data = sessionId
                ? await sessionService.getSession(sessionId)
                : null
            if (!data) {
                throw new GraphQLError('Not authenticated', {
                    extensions: { code: 'UNAUTHENTICATED' },
                })
            }
            return data
        })()
        return session
    }

    // One Discord/RBAC resolution per server per request, however many
    // fields ask for it.
    const guildContext = new DataLoader<string, GuildAccessContext | null>(
        async (guildIds) => {
            const data = await requireSession()
            return Promise.all(
                guildIds.map((id) =>
                    guildAccessService.resolveGuildContext(data, id),
                ),
            )
        },
    )

    const memberName = new DataLoader<string, string | null>(async (keys) =>
        Promise.all(
            keys.map(async (key) => {
                const [guildId, userId] = key.split(':')
                const member = await memberDisplayService.get(guildId, userId)
                return member?.name ?? null
            }),
        ),
    )

    return {
        requireSession,
        async requireGuildView(guildId, module) {
            await requireSession()
            const context = await guildContext.load(guildId)
            if (
                !context ||
                !guildAccessService.hasAccess(context, module, 'view')
            ) {
                throw new GraphQLError(
                    context
                        ? `Requires view access to ${module}`
                        : 'No access to this server',
                    { extensions: { code: 'FORBIDDEN' } },
                )
            }
        },
        authorizedGuilds() {
            guilds ??= requireSession().then((data) =>
                guildAccessService.listAuthorizedGuilds(data),
            )
            return guilds
        },
        memberName,
    }
}
