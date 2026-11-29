import { describe, test, expect } from 'vitest'
import en from './en.json'
import ptBR from './pt-BR.json'
import es from './es.json'

type Tree = { [key: string]: string | Tree }

/** Every leaf as `path -> value`. */
function leaves(tree: Tree, prefix = ''): Map<string, string> {
    const out = new Map<string, string>()
    for (const [key, value] of Object.entries(tree)) {
        const path = prefix ? `${prefix}.${key}` : key
        if (typeof value === 'string') out.set(path, value)
        else for (const [p, v] of leaves(value, path)) out.set(p, v)
    }
    return out
}

/** The key without its i18next plural suffix, so languages may differ there. */
const base = (path: string) =>
    path.replace(/_(zero|one|two|few|many|other)$/, '')
const placeholders = (s: string) =>
    [...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort()

const source = leaves(en as Tree)

describe.each([
    ['pt-BR', ptBR],
    ['es', es],
])('%s locale', (_name, locale) => {
    const target = leaves(locale as Tree)

    test('has every English key', () => {
        const have = new Set([...target.keys()].map(base))
        const missing = [...source.keys()].filter((k) => !have.has(base(k)))
        expect(missing).toEqual([])
    })

    test('has no key English lacks', () => {
        const known = new Set([...source.keys()].map(base))
        const extra = [...target.keys()].filter((k) => !known.has(base(k)))
        expect(extra).toEqual([])
    })

    test('keeps the placeholders of each string', () => {
        const wrong = [...source.entries()]
            .filter(([k]) => target.has(k))
            .filter(
                ([k, v]) =>
                    placeholders(v).join() !==
                    placeholders(target.get(k)!).join(),
            )
            .map(([k]) => k)
        expect(wrong).toEqual([])
    })
})
