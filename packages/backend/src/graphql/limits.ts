import {
    GraphQLError,
    Kind,
    Lexer,
    Source,
    TokenKind,
    type ASTVisitor,
    type SelectionSetNode,
    type ValidationContext,
} from 'graphql'

/**
 * Static limits checked before any resolver runs. Yoga sets none by default,
 * and without them one request can alias `trackHistory(limit: 100)` hundreds
 * of times: one hit on the rate limiter, hundreds of database queries.
 */
export const QUERY_LIMITS = {
    maxAliases: 10,
    maxDepth: 6,
    maxCost: 30,
    // Selections visited per document, with fragments expanded at each spread.
    maxNodes: 500,
    // Recursive parser safety ceiling, independent of field depth. The
    // validation visitor cannot run until the syntax tree exists.
    maxSyntaxNesting: 500,
    // Characters in the query string. The dashboard's query is about 1,000.
    maxQueryLength: 8000,
    // Request body in bytes. Same as the express.json() default (100 KB),
    // which does not read the other content types.
    maxBodyBytes: 102_400,
} as const

/** Check delimiter nesting using GraphQL tokens, not raw source characters.
 *  Literal strings and comments can contain arbitrary braces. A malformed
 *  token still receives Yoga's usual syntax error from the parser.
 */
export function checkSyntaxNesting(query: string): void {
    const lexer = new Lexer(new Source(query))
    let nesting = 0
    for (;;) {
        let kind: TokenKind
        try {
            kind = lexer.advance().kind
        } catch (error) {
            if (error instanceof GraphQLError) return
            throw error
        }
        if (kind === TokenKind.EOF) return
        if (
            kind === TokenKind.BRACE_L ||
            kind === TokenKind.BRACKET_L ||
            kind === TokenKind.PAREN_L
        ) {
            nesting += 1
            if (nesting > QUERY_LIMITS.maxSyntaxNesting) {
                throw new GraphQLError(
                    `Query exceeds limits: syntax nesting ${nesting}/${QUERY_LIMITS.maxSyntaxNesting}`,
                    {
                        extensions: {
                            code: 'QUERY_TOO_COMPLEX',
                            http: { status: 400 },
                        },
                    },
                )
            }
        } else if (
            kind === TokenKind.BRACE_R ||
            kind === TokenKind.BRACKET_R ||
            kind === TokenKind.PAREN_R
        ) {
            nesting = Math.max(0, nesting - 1)
        }
    }
}

// Fields that reach the database. Each costs 1, or LIST_WEIGHT under `guilds`
// because they then run once per server the user can open.
const COSTLY_FIELDS = new Set(['stats', 'trackHistory', 'leaderboard'])
const LIST_FIELDS = new Set(['guilds'])
const LIST_WEIGHT = 10

type Totals = {
    aliases: number
    depth: number
    cost: number
    nodes: number
}

function measure(
    context: ValidationContext,
    selectionSet: SelectionSetNode,
    depth: number,
    weight: number,
    totals: Totals,
    seenFragments: Set<string>,
): void {
    for (const selection of selectionSet.selections) {
        if (totals.nodes > QUERY_LIMITS.maxNodes) return
        totals.nodes += 1
        if (selection.kind === Kind.FIELD) {
            if (selection.alias) totals.aliases += 1
            if (COSTLY_FIELDS.has(selection.name.value)) totals.cost += weight
            totals.depth = Math.max(totals.depth, depth + 1)
            if (selection.selectionSet) {
                const inner = LIST_FIELDS.has(selection.name.value)
                    ? weight * LIST_WEIGHT
                    : weight
                measure(
                    context,
                    selection.selectionSet,
                    depth + 1,
                    inner,
                    totals,
                    seenFragments,
                )
            }
        } else if (selection.kind === Kind.INLINE_FRAGMENT) {
            measure(
                context,
                selection.selectionSet,
                depth,
                weight,
                totals,
                seenFragments,
            )
        } else {
            // Fragment cycles are rejected by the standard rules; this only
            // keeps the walk finite while they run.
            const name = selection.name.value
            const fragment = context.getFragment(name)
            if (!fragment || seenFragments.has(name)) continue
            seenFragments.add(name)
            measure(
                context,
                fragment.selectionSet,
                depth,
                weight,
                totals,
                seenFragments,
            )
            seenFragments.delete(name)
        }
    }
}

export function queryLimitsRule(context: ValidationContext): ASTVisitor {
    // Kept across operations so the whole document shares one node budget.
    let nodes = 0
    return {
        OperationDefinition(node) {
            const totals: Totals = { aliases: 0, depth: 0, cost: 0, nodes }
            measure(context, node.selectionSet, 0, 1, totals, new Set())
            nodes = totals.nodes
            const over: string[] = []
            if (totals.aliases > QUERY_LIMITS.maxAliases)
                over.push(
                    `aliases ${totals.aliases}/${QUERY_LIMITS.maxAliases}`,
                )
            if (totals.depth > QUERY_LIMITS.maxDepth)
                over.push(`depth ${totals.depth}/${QUERY_LIMITS.maxDepth}`)
            if (totals.cost > QUERY_LIMITS.maxCost)
                over.push(`cost ${totals.cost}/${QUERY_LIMITS.maxCost}`)
            if (totals.nodes > QUERY_LIMITS.maxNodes)
                over.push(`nodes ${totals.nodes}/${QUERY_LIMITS.maxNodes}`)
            if (over.length > 0) {
                context.reportError(
                    new GraphQLError(
                        `Query exceeds limits: ${over.join(', ')}`,
                        {
                            nodes: [node],
                            extensions: { code: 'QUERY_TOO_COMPLEX' },
                        },
                    ),
                )
            }
            return false
        },
    }
}
