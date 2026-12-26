import type { Express, Request } from 'express'
import { GraphQLError, validate } from 'graphql'
import { createSchema, createYoga, type Plugin } from 'graphql-yoga'
import { createContext } from './context'
import { checkSyntaxNesting, QUERY_LIMITS, queryLimitsRule } from './limits'
import { resolvers } from './resolvers'
import { typeDefs } from './schema'

const queryLimitsPlugin: Plugin = {
    // Yoga's GET parser calls JSON.parse before onParams. Classify that
    // client error here without returning the native parser's details.
    onRequestParse({ request, url }) {
        if (request.method !== 'GET') return
        for (const parameter of ['variables', 'extensions'] as const) {
            const value = url.searchParams.get(parameter)
            if (!value) continue // Yoga treats empty parameters as absent.
            try {
                JSON.parse(value)
            } catch (error) {
                if (!(error instanceof SyntaxError)) throw error
                throw new GraphQLError(`GET ${parameter} must be valid JSON.`, {
                    extensions: { code: 'BAD_REQUEST', http: { status: 400 } },
                })
            }
        }
    },
    // Runs before parse and for every content type, including those that
    // express.json() does not read. `params` is not checked yet at this point.
    onParams({ params }) {
        // Yoga rejects a query that is not a string with its own 400.
        const query: unknown = params?.query
        if (
            typeof query === 'string' &&
            query.length > QUERY_LIMITS.maxQueryLength
        ) {
            throw new GraphQLError(
                `Query exceeds limits: length ${query.length}/${QUERY_LIMITS.maxQueryLength}`,
                { extensions: { code: 'QUERY_TOO_COMPLEX' } },
            )
        }
        if (typeof query === 'string') checkSyntaxNesting(query)
    },
    // The limits run on their own first. Setting a result skips the standard
    // rules, so a query over the limits does not pay for them.
    onValidate({ params, setResult }) {
        const errors = validate(params.schema, params.documentAST, [
            queryLimitsRule,
        ])
        if (errors.length > 0) setResult(errors)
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
        // Keep nothing between requests: a cached validation error holds its
        // whole validation context, and a cached document its syntax tree.
        parserAndValidationCache: false,
        maxRequestBodySize: QUERY_LIMITS.maxBodyBytes,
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
