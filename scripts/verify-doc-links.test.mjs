import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
    extractLinks,
    findBrokenLinks,
    findOrphans,
    resolveLink,
} from './verify-doc-links.mjs'

test('extractLinks ignores links inside code', () => {
    const md =
        'see [a](a.md)\n```\n[b](b.md)\n```\nand `[c](c.md)` and [d](d.md "title")'
    assert.deepEqual(extractLinks(md), ['a.md', 'd.md'])
})

test('resolveLink skips external links and anchors, keeps relative paths', () => {
    assert.equal(resolveLink('docs/a.md', 'https://x.dev'), null)
    assert.equal(resolveLink('docs/a.md', 'mailto:x@y.z'), null)
    assert.equal(resolveLink('docs/a.md', '#top'), null)
    assert.equal(
        resolveLink('docs/guides/a.md', '../../decisions/x.md#why'),
        'decisions/x.md',
    )
    assert.equal(resolveLink('README.md', '/docs/README.md'), 'docs/README.md')
})

test('findBrokenLinks reports missing targets and skips ADRs', () => {
    const files = {
        'docs/README.md': '[ok](guides/a.md) [gone](guides/old.md)',
        'docs/guides/a.md': 'no links',
        'decisions/2026-01-01-x.md': '[stale](../docs/OLD.md)',
    }
    const exists = (p) => p in files
    const broken = findBrokenLinks(Object.keys(files), (f) => files[f], exists)
    assert.deepEqual(broken, ['docs/README.md: guides/old.md'])
})

test('findOrphans follows links from the index, folders count as their README', () => {
    const files = {
        'docs/README.md': '[arch](architecture/) [g](guides/a.md)',
        'docs/architecture/README.md': '[flow](flow.md)',
        'docs/architecture/flow.md': '',
        'docs/guides/a.md': '',
        'docs/guides/forgotten.md': '',
    }
    const orphans = findOrphans(Object.keys(files), (f) => files[f])
    assert.deepEqual(orphans, ['docs/guides/forgotten.md'])
})
