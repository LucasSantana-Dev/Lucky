import type { Express, Request } from 'express'
import { createSchema, createYoga, type Plugin } from 'graphql-yoga'
import { createContext } from './context'
import { queryLimitsRule } from './limits'
import { resolvers } from './resolvers'
import { typeDefs } from './schema'

const queryLimitsPlugin: Plugin = {
    onValidate({ addValidationRule }) {
        addValidationRule(queryLimitsRule)
    },
}

/**
 * Under /api so the one nginx in front of the site forwards it like the REST
 * routes (decisions/2026-12-09-one-origin-site-and-api.md); a bare /graphql
 * fell through to the static site. The shared /api limiter already covers it.
 */
export const GRAPHQL_PATH = '/api/graphql'

export function createGraphqlHandler() {
    return createYoga({
        schema: createSchema({ typeDefs, resolvers }),
        graphqlEndpoint: GRAPHQL_PATH,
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
    app.use(GRAPHQL_PATH, createGraphqlHandler())
}
