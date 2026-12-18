import {
    GraphQLError,
    Kind,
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
} as const

// Fields that reach the database. Each costs 1, or LIST_WEIGHT under `guilds`
// because they then run once per server the user can open.
const COSTLY_FIELDS = new Set(['stats', 'trackHistory', 'leaderboard'])
const LIST_FIELDS = new Set(['guilds'])
const LIST_WEIGHT = 10

type Totals = { aliases: number; depth: number; cost: number }

function measure(
    context: ValidationContext,
    selectionSet: SelectionSetNode,
    depth: number,
    weight: number,
    totals: Totals,
    seenFragments: Set<string>,
): void {
    for (const selection of selectionSet.selections) {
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
    return {
        OperationDefinition(node) {
            const totals: Totals = { aliases: 0, depth: 0, cost: 0 }
            measure(context, node.selectionSet, 0, 1, totals, new Set())
            const over: string[] = []
            if (totals.aliases > QUERY_LIMITS.maxAliases)
                over.push(
                    `aliases ${totals.aliases}/${QUERY_LIMITS.maxAliases}`,
                )
            if (totals.depth > QUERY_LIMITS.maxDepth)
                over.push(`depth ${totals.depth}/${QUERY_LIMITS.maxDepth}`)
            if (totals.cost > QUERY_LIMITS.maxCost)
                over.push(`cost ${totals.cost}/${QUERY_LIMITS.maxCost}`)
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
