import { readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// A green test that cannot turn red is worse than a missing test: it reads as
// coverage. This guard parses every spec in the repo and fails on the shapes
// that cannot fail:
//
//   literal-expect    expect(true).toBe(true), expect(1).toBe(1)
//   no-assertion      an it()/test() body with no expect/assert, directly or
//                     through a helper declared in the same file
//   silent-skip       `if (...) return` at the top of a test body with no
//                     log saying the test was skipped
//   swallowed-catch   a catch block inside a test that asserts nothing
//   length-gte-zero   expect(x.length).toBeGreaterThanOrEqual(0): always true
//   conditional-only  every assertion in the test sits under an `if` or in a
//                     catch block, so the test passes whenever the condition
//                     is false or the call stops throwing
//   bare-throw        .toThrow() / .rejects.toThrow() with no argument: any
//                     error passes, including a TypeError from a broken mock
//
// A legitimate exception carries `// vacuo-ok: <reason>` on the same line (or
// on the it()/test() line for no-assertion and conditional-only). See
// CONTRIBUTING.md, "A test that cannot fail is not a test".

const require = createRequire(import.meta.url)
const ts = require('typescript')

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
export const repoRoot = path.resolve(scriptDir, '..')

const TEST_FILE_RE = /\.(test|spec)\.(m?[jt]sx?|cjs)$/
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git', '.stryker-tmp', 'reports'])
const TEST_FN_NAMES = new Set(['it', 'test'])
const TEST_MODIFIERS = new Set(['only', 'concurrent', 'each', 'failing', 'fails', 'serial', 'sequential'])
const ASSERT_NAME_RE = /^(expect|assert|should|verify)/i
const SKIP_LOG_RE = /PULADO|SKIPPED|skip/i
const MARKER = 'vacuo-ok:'

export async function listTestFiles(root = repoRoot) {
    const out = []
    async function walk(dir) {
        let entries
        try {
            entries = await readdir(dir, { withFileTypes: true })
        } catch {
            return
        }
        for (const e of entries) {
            if (e.isDirectory()) {
                if (!SKIP_DIRS.has(e.name)) await walk(path.join(dir, e.name))
            } else if (TEST_FILE_RE.test(e.name)) {
                out.push(path.join(dir, e.name))
            }
        }
    }
    await walk(path.join(root, 'packages'))
    await walk(path.join(root, 'scripts'))
    return out.sort()
}

// Identifiers that appear on the right of an assignment, e.g. `thrown = e`.
// A fixed regex instead of one built from the catch variable's name: a name
// like `$e` would otherwise be read as regex syntax.
function assignedNames(text) {
    return new Set([...text.matchAll(/=\s*([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))
}

function calleeRootName(expr) {
    // expect(x).toBe -> 'expect'; assert.equal -> 'assert'; t.assert.ok -> 'assert'
    let e = expr
    while (e) {
        if (ts.isIdentifier(e)) return e.text
        if (ts.isPropertyAccessExpression(e)) {
            if (ASSERT_NAME_RE.test(e.name.text)) return e.name.text
            e = e.expression
            continue
        }
        if (ts.isCallExpression(e)) {
            e = e.expression
            continue
        }
        if (ts.isElementAccessExpression(e) || ts.isNonNullExpression(e) || ts.isParenthesizedExpression(e)) {
            e = e.expression
            continue
        }
        return null
    }
    return null
}

function isTestCall(node) {
    if (!ts.isCallExpression(node)) return false
    let callee = node.expression
    // it.each(table)(name, fn)
    if (ts.isCallExpression(callee)) callee = callee.expression
    if (ts.isPropertyAccessExpression(callee)) {
        // it.only / it.concurrent / it.each / test.serial run a test; skip,
        // todo and the hooks (test.beforeEach, test.describe, test.step) do not.
        if (!TEST_MODIFIERS.has(callee.name.text)) return false
        callee = callee.expression
    }
    return ts.isIdentifier(callee) && TEST_FN_NAMES.has(callee.text)
}

function testFunction(node) {
    for (let i = node.arguments.length - 1; i >= 0; i--) {
        const a = node.arguments[i]
        if (ts.isArrowFunction(a) || ts.isFunctionExpression(a)) return a
    }
    return null
}

function isLiteral(node) {
    if (!node) return false
    if (ts.isParenthesizedExpression(node)) return isLiteral(node.expression)
    return (
        node.kind === ts.SyntaxKind.TrueKeyword ||
        node.kind === ts.SyntaxKind.FalseKeyword ||
        node.kind === ts.SyntaxKind.NullKeyword ||
        ts.isNumericLiteral(node) ||
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        (ts.isIdentifier(node) && node.text === 'undefined') ||
        (ts.isPrefixUnaryExpression(node) && ts.isNumericLiteral(node.operand))
    )
}

function containsAssertion(node, assertingHelpers, { skipConditionals = false } = {}) {
    let found = false
    function visit(n) {
        if (found) return
        // an assertion that only runs in a catch block is conditional too: if
        // the call stops throwing, the test passes without asserting anything
        if (skipConditionals && (ts.isIfStatement(n) || ts.isConditionalExpression(n) || ts.isCatchClause(n))) return
        // nested functions (callbacks, page.on handlers) may never run
        if (skipConditionals && n !== node && (ts.isArrowFunction(n) || ts.isFunctionExpression(n))) {
            if (!isInlineCallback(n)) return
        }
        if (ts.isCallExpression(n)) {
            const name = calleeRootName(n.expression)
            if (name && (ASSERT_NAME_RE.test(name) || assertingHelpers.has(name))) {
                found = true
                return
            }
        }
        // `expect.assertions(n)` and friends are covered above; a thrown Error
        // is also an assertion (node:test style `if (!ok) throw new Error()`).
        if (ts.isThrowStatement(n)) {
            found = true
            return
        }
        ts.forEachChild(n, visit)
    }
    visit(node)
    return found
}

function collectAssertingHelpers(sf) {
    // Functions declared in the file (any depth) whose body asserts. Iterate
    // to a fixpoint so helper -> helper -> expect chains resolve.
    const fns = []
    function visit(n) {
        if (ts.isFunctionDeclaration(n) && n.name && n.body) fns.push([n.name.text, n.body])
        if (
            ts.isVariableDeclaration(n) &&
            ts.isIdentifier(n.name) &&
            n.initializer &&
            (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
        )
            fns.push([n.name.text, n.initializer.body])
        ts.forEachChild(n, visit)
    }
    visit(sf)
    const asserting = new Set()
    let changed = true
    while (changed) {
        changed = false
        for (const [name, body] of fns) {
            if (!asserting.has(name) && containsAssertion(body, asserting)) {
                asserting.add(name)
                changed = true
            }
        }
    }
    return asserting
}

function lineOf(sf, node) {
    return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line
}

export function scanSource(fileName, text) {
    const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind(fileName))
    const lines = text.split('\n')
    const hasMarker = (line) => (lines[line] ?? '').includes(MARKER)
    const findings = []
    const push = (rule, node, extra = {}) => {
        const line = lineOf(sf, node)
        if (hasMarker(line)) return
        findings.push({ rule, line: line + 1, ...extra })
    }
    const helpers = collectAssertingHelpers(sf)

    function visit(n) {
        if (ts.isCallExpression(n)) {
            // literal-expect: expect(<literal>).matcher(<literal or nothing>)
            if (ts.isIdentifier(n.expression) && n.expression.text === 'expect' && isLiteral(n.arguments[0])) {
                const parent = n.parent
                if (ts.isPropertyAccessExpression(parent) && ts.isCallExpression(parent.parent)) {
                    const args = parent.parent.arguments
                    if (args.length === 0 || args.every(isLiteral)) push('literal-expect', n)
                }
            }
            // length-gte-zero: a length/size is never negative
            if (
                ts.isPropertyAccessExpression(n.expression) &&
                n.expression.name.text === 'toBeGreaterThanOrEqual' &&
                n.arguments.length === 1 &&
                ts.isNumericLiteral(n.arguments[0]) &&
                n.arguments[0].text === '0'
            ) {
                const subject = expectSubject(n.expression.expression)
                if (
                    subject &&
                    ts.isPropertyAccessExpression(subject) &&
                    (subject.name.text === 'length' || subject.name.text === 'size')
                )
                    push('length-gte-zero', n)
            }
            // bare-throw: .toThrow() / .toThrowError() with no argument
            if (
                ts.isPropertyAccessExpression(n.expression) &&
                (n.expression.name.text === 'toThrow' || n.expression.name.text === 'toThrowError') &&
                n.arguments.length === 0 &&
                !isNegated(n.expression.expression)
            ) {
                push('bare-throw', n)
            }
        }

        if (isTestCall(n)) {
            const fn = testFunction(n)
            if (fn) {
                // it.each([[label, async () => { expect(...) }]])('%s', (_, t) => t())
                // keeps its assertions in the table, so the table counts too.
                const table = ts.isCallExpression(n.expression) ? n.expression : null
                if (!containsAssertion(fn.body, helpers) && !(table && containsAssertion(table, helpers)))
                    push('no-assertion', n)
                else if (
                    !table &&
                    !usesDoneCallback(fn) &&
                    !containsAssertion(fn.body, helpers, { skipConditionals: true })
                )
                    push('conditional-only', n)
                if (ts.isBlock(fn.body)) checkBody(fn.body)
            }
        }
        ts.forEachChild(n, visit)
    }

    function checkBody(block) {
        // `expect(r.success).toBe(false); if (r.success) return` is TypeScript
        // narrowing after an assertion, not a skip: only a return that comes
        // before any assertion can turn the whole test into a no-op.
        let asserted = false
        for (const st of block.statements) {
            if (!asserted && ts.isIfStatement(st) && returnsSilently(st.thenStatement)) push('silent-skip', st)
            if (containsAssertion(st, helpers)) asserted = true
        }
        function visitCatch(n) {
            if (ts.isCatchClause(n) && !containsAssertion(n.block, helpers)) {
                const text = n.block.getText(sf)
                // a catch that rethrows or logs a skip is fine
                // ...as is one that hands the error to a later assertion
                // (`catch (e) { thrown = e }`).
                const recordsError =
                    n.variableDeclaration &&
                    ts.isIdentifier(n.variableDeclaration.name) &&
                    assignedNames(text).has(n.variableDeclaration.name.text)
                if (!/\bthrow\b/.test(text) && !SKIP_LOG_RE.test(text) && !recordsError)
                    push('swallowed-catch', n)
            }
            ts.forEachChild(n, visitCatch)
        }
        visitCatch(block)
    }

    function returnsSilently(stmt) {
        if (ts.isReturnStatement(stmt)) return true
        if (ts.isBlock(stmt)) {
            const hasReturn = stmt.statements.some(ts.isReturnStatement)
            if (!hasReturn) return false
            const text = stmt.getText(sf)
            return !SKIP_LOG_RE.test(text)
        }
        return false
    }

    visit(sf)
    return findings
}

// Callbacks that run synchronously or are awaited as part of the assertion:
// arr.forEach(x => expect(x)), expect(() => f()).toThrow(), await step(...).
function isInlineCallback(fn) {
    const call = fn.parent
    if (!call || !ts.isCallExpression(call)) return false
    const callee = call.expression
    const name = ts.isPropertyAccessExpression(callee)
        ? callee.name.text
        : ts.isIdentifier(callee)
          ? callee.text
          : ''
    return /^(forEach|map|every|some|filter|reduce|flatMap|expect|step|waitFor|act|run|then|poll|toPass|each|withTimeout)$/.test(name) || ASSERT_NAME_RE.test(name)
}

// A jest test that takes `done` times out unless the callback holding the
// assertions runs, so assertions inside callbacks are reachable.
function usesDoneCallback(fn) {
    const p = fn.parameters[0]
    return !!p && ts.isIdentifier(p.name) && /^(done|cb|callback)$/.test(p.name.text)
}

function expectSubject(expr) {
    // expect(x).not.toBe -> x ; expect(x).toBe -> x
    let e = expr
    while (ts.isPropertyAccessExpression(e)) e = e.expression
    if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === 'expect') return e.arguments[0]
    return null
}

function isNegated(expr) {
    // expect(fn).not.toThrow() is a real assertion: it fails on any throw.
    return ts.isPropertyAccessExpression(expr) && expr.name.text === 'not'
}

function scriptKind(fileName) {
    if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX
    if (fileName.endsWith('.ts')) return ts.ScriptKind.TS
    if (fileName.endsWith('.jsx')) return ts.ScriptKind.JSX
    return ts.ScriptKind.JS
}

export async function scanRepo(root = repoRoot) {
    const files = await listTestFiles(root)
    const results = []
    for (const f of files) {
        const text = await readFile(f, 'utf8')
        for (const finding of scanSource(f, text)) results.push({ file: path.relative(root, f), ...finding })
    }
    return { files, results }
}

export function formatFindings(results) {
    return results.map((r) => `${r.file}:${r.line} ${r.rule}`)
}

async function main() {
    const { files, results } = await scanRepo()
    if (files.length < 100) {
        console.error(`only ${files.length} test files found; the glob is broken`)
        process.exit(1)
    }
    const errors = formatFindings(results)
    if (errors.length) {
        console.error(
            'Tests that cannot fail (see CONTRIBUTING.md, "A test that cannot fail is not a test"):\n' +
                errors.map((e) => '  ' + e).join('\n'),
        )
        process.exit(1)
    }
    console.log(`verify-test-assertions: ${files.length} test files, no vacuous test`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main()
}
