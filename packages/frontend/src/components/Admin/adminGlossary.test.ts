import { describe, expect, test } from 'vitest'
import en from '@/locales/en.json'
import ptBR from '@/locales/pt-BR.json'
import es from '@/locales/es.json'
import { ADMIN_HEALTH_STATES, ADMIN_METRIC_KEYS } from './adminGlossary'
import { OVERVIEW_KPIS } from './overviewKpis'

type Glossary = {
    metrics: Record<string, Record<string, string>>
    health: Record<string, Record<string, string>>
}
const LOCALES = {
    en: en.admin.glossary as unknown as Glossary,
    'pt-BR': ptBR.admin.glossary as unknown as Glossary,
    es: es.admin.glossary as unknown as Glossary,
}
const DASHES = /[–—]/

describe.each(Object.entries(LOCALES))('%s admin legends', (_, g) => {
    test('every metric, column and chart has label, short and help', () => {
        const missing = ADMIN_METRIC_KEYS.filter(
            (k) =>
                !g.metrics[k]?.label?.trim() ||
                !g.metrics[k]?.short?.trim() ||
                !g.metrics[k]?.help?.trim(),
        )
        expect(missing).toEqual([])
    })

    test('every health state has a label and its rule', () => {
        const missing = ADMIN_HEALTH_STATES.filter(
            (s) => !g.health[s]?.label?.trim() || !g.health[s]?.rule?.trim(),
        )
        expect(missing).toEqual([])
    })

    test('no glossary key is left over, and no dashes', () => {
        expect(Object.keys(g.metrics).sort()).toEqual(
            [...ADMIN_METRIC_KEYS].sort(),
        )
        expect(Object.keys(g.health).sort()).toEqual(
            [...ADMIN_HEALTH_STATES].sort(),
        )
        expect(DASHES.test(JSON.stringify(g))).toBe(false)
    })

    test('labels avoid bare jargon (p95, p50, WAG)', () => {
        const labels = Object.values(g.metrics).map((m) => m.label)
        expect(labels.filter((l) => /\b(p95|p50|wag)\b/i.test(l))).toEqual([])
    })
})

test('every overview KPI has a glossary entry', () => {
    const kpis = OVERVIEW_KPIS.flatMap((g) => g.items.map((i) => i.metric))
    expect(kpis.filter((k) => !ADMIN_METRIC_KEYS.includes(k))).toEqual([])
    expect(kpis).toHaveLength(13)
})
