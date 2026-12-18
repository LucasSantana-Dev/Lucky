import type { Express, Request } from 'express'
import { createSchema, createYoga, type Plugin } from 'graphql-yoga'
import { apiLimiter } from '../middleware/rateLimit'
import { createContext } from './context'
import { queryLimitsRule } from './limits'
import { resolvers } from './resolvers'
import { typeDefs } from './schema'

const queryLimitsPlugin: Plugin = {
    onValidate({ addValidationRule }) {
        addValidationRule(queryLimitsRule)
    },
}

export function createGraphqlHandler() {
    return createYoga({
        schema: createSchema({ typeDefs, resolvers }),
        graphqlEndpoint: '/graphql',
        // Read-only API: no GraphiQL page (it needs inline scripts the
        // dashboard CSP forbids) and no query logging of user data.
        graphiql: false,
        maskedErrors: process.env.NODE_ENV === 'production',
        plugins: [queryLimitsPlugin],
        // Node's server adapter exposes the Express request as `req`.
        context: (initial) =>
            createContext((initial as unknown as { req: Request }).req),
    })
}

/**
 * Mounts GraphQL next to the REST API. Authentication is the same cookie
 * session the REST routes use; authorization is checked per field against the
 * same per-server RBAC (context.ts).
 */
export function setupGraphqlRoute(app: Express): void {
    app.use('/graphql', apiLimiter, createGraphqlHandler())
}
