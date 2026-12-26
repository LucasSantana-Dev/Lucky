/**
 * Visible text must go through i18n (2026-11-29). The dashboard ships in
 * en, pt-BR and es, and text written straight into a component shows up in
 * English for everyone. This walks every component and page and fails on
 * JSX text, a visible attribute (placeholder, aria-label, title, alt, label,
 * description) or a toast written as a literal.
 *
 * Fix a failure with t('...') and a key in all three locale files. Brand and
 * product names, commands and code samples are allowed below.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

/** Long-form English pages (docs, legal, changelog) are out of scope. */
const SKIPPED_FILES = new Set([
    'data/docsContent.tsx',
    'pages/PrivacyPolicy.tsx',
    'pages/TermsOfService.tsx',
    'pages/Changelog.tsx',
    'pages/Docs.tsx',
    'components/DocsShell/DocsShell.tsx',
])

const VISIBLE_ATTRIBUTES = new Set([
    'placeholder',
    'aria-label',
    'title',
    'alt',
    'label',
    'description',
])

/** Text that reads the same in every language. */
const ALLOWED = new Set([
    'Lucky',
    'Spotify',
    'Last.fm',
    'Twitch',
    'Discord',
    'YouTube',
    'top.gg',
    'Emoji',
    'JSON',
    'CHANGELOG.md',
    'GitHub',
    'Rythm',
    'XP',
    'lucky',
    'github',
    'docs',
    'changelog',
    '#música',
    'cid:',
])

function listSources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) return listSources(path)
        if (!/\.tsx$/.test(name) || /\.(test|spec|stories)\.tsx$/.test(name))
            return []
        return [path]
    })
}

function needsTranslation(text: string): boolean {
    const value = text.replace(/\s+/g, ' ').trim()
    if (!/[A-Za-z]{2,}/.test(value)) return false
    if (ALLOWED.has(value)) return false
    if (value.startsWith('/')) return false // slash commands
    if (/^[A-Z0-9_]+$/.test(value)) return false // env var names
    if (/^[\w.-]+@[\w.-]+$/.test(value)) return false
    return true
}

/** The operators whose result can be one of the texts, unlike `===`. */
const TEXT_OPERATORS = new Set([
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.QuestionQuestionToken,
    ts.SyntaxKind.AmpersandAmpersandToken,
    ts.SyntaxKind.PlusToken,
])

/** Literals an expression can end up showing: `a ? 'x' : 'y'`, `a || 'x'`. */
function shownLiterals(node: ts.Expression): string[] {
    if (ts.isStringLiteralLike(node)) return [node.text]
    if (ts.isTemplateExpression(node))
        return [
            node.head.text,
            ...node.templateSpans.map((s) => s.literal.text),
        ]
    if (ts.isParenthesizedExpression(node))
        return shownLiterals(node.expression)
    if (ts.isConditionalExpression(node))
        return [node.whenTrue, node.whenFalse].flatMap(shownLiterals)
    if (
        ts.isBinaryExpression(node) &&
        TEXT_OPERATORS.has(node.operatorToken.kind)
    )
        return [node.left, node.right].flatMap(shownLiterals)
    return []
}

/** `<p>{...}</p>` or a visible attribute; other attributes are not text. */
function isShown(node: ts.JsxExpression, file: ts.SourceFile): boolean {
    return (
        !ts.isJsxAttribute(node.parent) ||
        VISIBLE_ATTRIBUTES.has(node.parent.name.getText(file))
    )
}

function findings(path: string): string[] {
    const source = readFileSync(path, 'utf8')
    const file = ts.createSourceFile(
        path,
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
    )
    const out: string[] = []
    const at = (node: ts.Node) =>
        file.getLineAndCharacterOfPosition(node.getStart()).line + 1
    const visit = (node: ts.Node) => {
        if (ts.isJsxText(node) && needsTranslation(node.text)) {
            out.push(`${at(node)}: text "${node.text.trim()}"`)
        } else if (
            ts.isJsxAttribute(node) &&
            VISIBLE_ATTRIBUTES.has(node.name.getText(file)) &&
            node.initializer &&
            ts.isStringLiteral(node.initializer) &&
            needsTranslation(node.initializer.text)
        ) {
            out.push(
                `${at(node)}: ${node.name.getText(file)}="${node.initializer.text}"`,
            )
        } else if (
            ts.isJsxExpression(node) &&
            node.expression &&
            isShown(node, file)
        ) {
            for (const text of shownLiterals(node.expression)) {
                if (needsTranslation(text)) out.push(`${at(node)}: "${text}"`)
            }
        } else if (
            ts.isCallExpression(node) &&
            /^toast(\.\w+)?$/.test(node.expression.getText(file)) &&
            node.arguments[0] &&
            (ts.isStringLiteral(node.arguments[0]) ||
                ts.isNoSubstitutionTemplateLiteral(node.arguments[0])) &&
            needsTranslation(node.arguments[0].text)
        ) {
            out.push(`${at(node)}: toast "${node.arguments[0].text}"`)
        }
        ts.forEachChild(node, visit)
    }
    visit(file)
    return out
}

describe('visible text goes through i18n', () => {
    const files = listSources(SRC).filter(
        (path) => !SKIPPED_FILES.has(relative(SRC, path).split(sep).join('/')),
    )

    it('finds the components to check', () => {
        expect(files.length).toBeGreaterThan(50)
    })

    it('has no hardcoded English in components and pages', () => {
        const report = files
            .map((path) => [relative(SRC, path), findings(path)] as const)
            .filter(([, list]) => list.length > 0)
            .map(([path, list]) => `${path}\n  ${list.join('\n  ')}`)
        expect(report).toEqual([])
    })
})
