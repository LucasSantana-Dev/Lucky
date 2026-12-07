#!/usr/bin/env node
// Keeps the documentation tree navigable:
//   1. every relative link in a tracked Markdown file points at a file that exists;
//   2. every page under docs/ is reachable by following links from docs/README.md.
// ADRs (decisions/) are records of their time: their links are not rewritten
// when files move, so they are skipped. CHANGELOG.md and .claude/skills too.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'

const SKIP_PREFIXES = ['decisions/', '.claude/', 'node_modules/']
const SKIP_FILES = new Set(['CHANGELOG.md'])
const INDEX = 'docs/README.md'

export function extractLinks(markdown) {
    const withoutCode = markdown
        .replace(/```[\s\S]*?```/g, '')
        .replace(/`[^`\n]*`/g, '')
    const links = []
    const re = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
    let m
    while ((m = re.exec(withoutCode)) !== null) links.push(m[1])
    return links
}

export function resolveLink(fromFile, target) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) {
        return null
    }
    const path = decodeURIComponent(target.split('#')[0].split('?')[0])
    if (!path) return null
    if (path.startsWith('/')) return normalize(path.slice(1))
    return normalize(join(dirname(fromFile), path))
}

function isChecked(file) {
    if (!file.endsWith('.md') || SKIP_FILES.has(file)) return false
    return !SKIP_PREFIXES.some((p) => file.startsWith(p))
}

export function findBrokenLinks(files, read, exists) {
    const broken = []
    for (const file of files.filter(isChecked)) {
        for (const target of extractLinks(read(file))) {
            const resolved = resolveLink(file, target)
            if (resolved !== null && !exists(resolved)) {
                broken.push(`${file}: ${target}`)
            }
        }
    }
    return broken
}

export function findOrphans(files, read) {
    const docs = new Set(
        files.filter((f) => f.startsWith('docs/') && f.endsWith('.md')),
    )
    if (!docs.has(INDEX)) return [...docs]
    const seen = new Set([INDEX])
    const queue = [INDEX]
    while (queue.length > 0) {
        const file = queue.shift()
        for (const target of extractLinks(read(file))) {
            let resolved = resolveLink(file, target)
            if (resolved === null) continue
            if (!resolved.endsWith('.md'))
                resolved = join(resolved, 'README.md')
            if (docs.has(resolved) && !seen.has(resolved)) {
                seen.add(resolved)
                queue.push(resolved)
            }
        }
    }
    return [...docs].filter((f) => !seen.has(f))
}

function main() {
    const files = execFileSync('git', ['ls-files', '*.md'], {
        encoding: 'utf8',
    })
        .split('\n')
        .filter(Boolean)
    const read = (f) => readFileSync(f, 'utf8')
    const exists = (p) => {
        if (!existsSync(p)) return false
        return statSync(p).isFile() || statSync(p).isDirectory()
    }
    const broken = findBrokenLinks(files, read, exists)
    const orphans = findOrphans(files, read)
    for (const b of broken) console.error(`broken link  ${b}`)
    for (const o of orphans)
        console.error(`not indexed  ${o} (link it from ${INDEX})`)
    if (broken.length > 0 || orphans.length > 0) {
        console.error(
            `\n${broken.length} broken link(s), ${orphans.length} page(s) missing from the docs index.`,
        )
        process.exit(1)
    }
    console.log('Doc links ok.')
}

if (import.meta.url === `file://${process.argv[1]}`) main()
