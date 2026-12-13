/**
 * Types a deliberately partial fixture (a stub holding only the members the
 * code under test reads) as the full type it stands in for.
 *
 * Replaces `value as never`: `never` is assignable to everything, so it hides
 * the target type at the call site. Here the target is either named at the
 * call (`partial<GuildQueue>(queue)`) or inferred from the parameter the value
 * is passed to (`handler(partial(queue))`). The one widening cast lives in this
 * helper and the object is returned as is (no copy), so identity assertions on
 * the original keep working.
 *
 * `T` defaults to `never` so a fixture that is declared on its own
 * (`const x = partial({...})`) stays assignable wherever it is later passed.
 */
export function partial<T = never>(value: unknown): T {
    return value as unknown as T
}
