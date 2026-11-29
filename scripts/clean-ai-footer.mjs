#!/usr/bin/env node
// Replaces the commit on top of main with the same commit minus its AI
// attribution (same tree, parents, author and dates), for the case where a
// squash merge already put a footer on main.
//
//   npm run fix:ai-footer -- <sha>            # asks before changing anything
//   npm run fix:ai-footer -- <sha> --yes      # no question
//   options: --repo owner/name  --branch main
//
// Needs `gh` signed in as a repo admin. Only the branch tip can be replaced:
// a dirty commit with commits after it would mean rewriting all of them.
//
// What it does, in order:
//   1. refuses unless <sha> is the tip of the branch, is not tagged and the
//      branch does not require signed commits; nothing has changed yet
//   2. creates the clean commit and checks its tree is identical
//   3. saves a snapshot of the classic protection and of every repository
//      ruleset on the branch (path printed, for recovery by hand)
//   4. disables those rulesets, opens the protection (force push on, admins
//      off), checks the tip again and force-moves the branch to the new commit
//   5. always restores the snapshot, even on error or Ctrl-C, and compares
//      what GitHub reports afterwards with the snapshot

import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { findAiFooter, stripAiFooter } from './ai-footer.mjs'

const enabled = (x) => Boolean(x?.enabled)
const allowances = (r) => ({
    users: (r.users ?? []).map((u) => u.login),
    teams: (r.teams ?? []).map((t) => t.slug),
    apps: (r.apps ?? []).map((a) => a.slug),
})

/** GET branches/:b/protection response -> PUT branches/:b/protection body. */
export function protectionToPut(p) {
    const checks = p.required_status_checks
    const reviews = p.required_pull_request_reviews
    return {
        required_status_checks: checks
            ? {
                  strict: Boolean(checks.strict),
                  checks: (checks.checks ?? []).map((c) =>
                      c.app_id == null
                          ? { context: c.context }
                          : { context: c.context, app_id: c.app_id },
                  ),
              }
            : null,
        enforce_admins: enabled(p.enforce_admins),
        required_pull_request_reviews: reviews
            ? {
                  dismiss_stale_reviews: Boolean(reviews.dismiss_stale_reviews),
                  require_code_owner_reviews: Boolean(
                      reviews.require_code_owner_reviews,
                  ),
                  required_approving_review_count:
                      reviews.required_approving_review_count ?? 0,
                  require_last_push_approval: Boolean(
                      reviews.require_last_push_approval,
                  ),
                  ...(reviews.dismissal_restrictions
                      ? {
                            dismissal_restrictions: allowances(
                                reviews.dismissal_restrictions,
                            ),
                        }
                      : {}),
                  ...(reviews.bypass_pull_request_allowances
                      ? {
                            bypass_pull_request_allowances: allowances(
                                reviews.bypass_pull_request_allowances,
                            ),
                        }
                      : {}),
              }
            : null,
        restrictions: p.restrictions ? allowances(p.restrictions) : null,
        required_linear_history: enabled(p.required_linear_history),
        allow_force_pushes: enabled(p.allow_force_pushes),
        allow_deletions: enabled(p.allow_deletions),
        block_creations: enabled(p.block_creations),
        required_conversation_resolution: enabled(
            p.required_conversation_resolution,
        ),
        lock_branch: enabled(p.lock_branch),
        allow_fork_syncing: enabled(p.allow_fork_syncing),
    }
}

/** Thin `gh api` wrapper; `exec` is swappable for tests. */
export function makeGh(exec = execFileSync) {
    const run = (args, input) => {
        const out = exec('gh', ['api', ...args], {
            input,
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'pipe'],
        })
        return out && out.trim() ? JSON.parse(out) : null
    }
    return {
        get: (path) => run([path]),
        /** GET that returns null on 404 instead of throwing. */
        find: (path) => {
            try {
                return run([path])
            } catch (err) {
                if (
                    /HTTP 404|Not Found|not protected/i.test(
                        String(err.stderr ?? err.message),
                    )
                )
                    return null
                throw err
            }
        },
        send: (method, path, body) =>
            run(['-X', method, path, '--input', '-'], JSON.stringify(body)),
    }
}

class Refused extends Error {}

/**
 * Returns { status: 'clean' | 'cancelled' | 'replaced', newSha?, restoreOk? }.
 * Throws Refused before any change when the commit cannot be replaced safely.
 */
export async function replaceDirtyTip({
    gh,
    repo,
    branch = 'main',
    sha,
    confirm = async () => true,
    log = console.log,
    snapshotDir = tmpdir(),
}) {
    const R = `repos/${repo}`
    const full = gh.get(`${R}/commits/${sha}`).sha
    const tip = gh.get(`${R}/branches/${branch}`).commit.sha
    if (full !== tip) {
        throw new Refused(
            `${full.slice(0, 7)} não é o topo da ${branch} (o topo é ${tip.slice(0, 7)}). Nada foi mudado.`,
        )
    }

    const commit = gh.get(`${R}/git/commits/${full}`)
    const hits = findAiFooter(commit.message)
    if (!hits.length) {
        log(
            `${full.slice(0, 7)} não tem crédito de IA. Já feito, nada a mudar.`,
        )
        return { status: 'clean' }
    }

    const tags = gh.get(`${R}/tags?per_page=100`) ?? []
    const tagged = tags.filter((t) => t.commit?.sha === full).map((t) => t.name)
    if (tagged.length) {
        throw new Refused(
            `${full.slice(0, 7)} tem tag (${tagged.join(', ')}); trocar deixaria a tag no commit antigo. Nada foi mudado.`,
        )
    }

    const protection = gh.find(`${R}/branches/${branch}/protection`)
    if (enabled(protection?.required_signatures)) {
        throw new Refused(
            `${branch} exige commits assinados e o commit novo não é assinado. Nada foi mudado.`,
        )
    }

    log(`Linhas que saem do ${full.slice(0, 7)}:`)
    for (const hit of hits) log(`  ${hit.text}`)
    if (!(await confirm())) return { status: 'cancelled' }

    const message = stripAiFooter(commit.message)
    const created = gh.send('POST', `${R}/git/commits`, {
        message,
        tree: commit.tree.sha,
        parents: commit.parents.map((p) => p.sha),
        author: commit.author,
        committer: commit.committer,
    })
    if (created.tree.sha !== commit.tree.sha) {
        throw new Refused(
            'O commit novo ficou com outra árvore. Nada foi mudado na branch.',
        )
    }
    log(
        `Commit limpo criado: ${created.sha.slice(0, 7)} (mesma árvore, autor e datas).`,
    )

    // Snapshot every gate on the branch before touching any of them.
    const rules = gh.get(`${R}/rules/branches/${branch}`) ?? []
    const rulesetIds = [
        ...new Set(
            rules
                .filter((r) => r.ruleset_source_type === 'Repository')
                .map((r) => r.ruleset_id),
        ),
    ]
    const orgRulesets = rules.filter(
        (r) => r.ruleset_source_type !== 'Repository',
    )
    if (orgRulesets.length) {
        log(
            'Aviso: um ruleset da organização também vale aqui e não dá pra desligar daqui.',
        )
    }
    const rulesets = rulesetIds.map((id) => {
        const rs = gh.get(`${R}/rulesets/${id}`)
        return { id, name: rs.name, enforcement: rs.enforcement }
    })
    const lockedProtection = protection ? protectionToPut(protection) : null
    // Private dir from mkdtemp, file only readable by the owner.
    const snapshotPath = join(
        mkdtempSync(join(snapshotDir, 'branch-gates-')),
        `${repo.replace('/', '-')}-${branch}.json`,
    )
    writeFileSync(
        snapshotPath,
        JSON.stringify(
            {
                repo,
                branch,
                oldSha: full,
                newSha: created.sha,
                protection: lockedProtection,
                rulesets,
            },
            null,
            2,
        ),
        { mode: 0o600, flag: 'wx' },
    )
    log(`Cópia da proteção e dos rulesets: ${snapshotPath}`)

    let restoreOk
    try {
        for (const rs of rulesets) {
            gh.send('PUT', `${R}/rulesets/${rs.id}`, {
                enforcement: 'disabled',
            })
            log(`Ruleset "${rs.name}" (${rs.id}) desligado.`)
        }
        if (lockedProtection) {
            gh.send('PUT', `${R}/branches/${branch}/protection`, {
                ...lockedProtection,
                enforce_admins: false,
                allow_force_pushes: true,
            })
            log(
                'Proteção clássica aberta (force push ligado, admins desligado).',
            )
        }
        const tipNow = gh.get(`${R}/branches/${branch}`).commit.sha
        if (tipNow !== full) {
            throw new Refused(
                `${branch} andou pra ${tipNow.slice(0, 7)} no meio do caminho; não troquei.`,
            )
        }
        const ref = gh.send('PATCH', `${R}/git/refs/heads/${branch}`, {
            sha: created.sha,
            force: true,
        })
        if (ref.object.sha !== created.sha) {
            throw new Error(
                `A ${branch} ficou em ${ref.object.sha.slice(0, 7)}, não no commit novo.`,
            )
        }
        log(`${branch} agora em ${ref.object.sha.slice(0, 7)}.`)
    } finally {
        restoreOk = restoreGates({
            gh,
            R,
            branch,
            lockedProtection,
            rulesets,
            log,
        })
        log(
            restoreOk
                ? 'Proteção e rulesets religados e idênticos à cópia.'
                : `CONFERIR À MÃO: a proteção ficou diferente da cópia em ${snapshotPath}.`,
        )
    }
    return { status: 'replaced', newSha: created.sha, restoreOk }
}

/** Puts every gate back, each step on its own so one failure skips none. */
export function restoreGates({
    gh,
    R,
    branch,
    lockedProtection,
    rulesets,
    log,
}) {
    let ok = true
    if (lockedProtection) {
        try {
            gh.send(
                'PUT',
                `${R}/branches/${branch}/protection`,
                lockedProtection,
            )
        } catch (err) {
            ok = false
            log(`Falhou ao religar a proteção: ${err.message}`)
        }
    }
    for (const rs of rulesets) {
        try {
            gh.send('PUT', `${R}/rulesets/${rs.id}`, {
                enforcement: rs.enforcement,
            })
        } catch (err) {
            ok = false
            log(`Falhou ao religar o ruleset ${rs.id}: ${err.message}`)
        }
    }
    try {
        if (lockedProtection) {
            const now = gh.get(`${R}/branches/${branch}/protection`)
            if (!isDeepStrictEqual(protectionToPut(now), lockedProtection))
                ok = false
        }
        for (const rs of rulesets) {
            if (gh.get(`${R}/rulesets/${rs.id}`).enforcement !== rs.enforcement)
                ok = false
        }
    } catch (err) {
        ok = false
        log(`Não consegui reler a proteção: ${err.message}`)
    }
    return ok
}

function parseArgs(argv) {
    const args = { yes: false, branch: 'main' }
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i]
        if (a === '--yes' || a === '-y') args.yes = true
        else if (a === '--repo') args.repo = argv[++i]
        else if (a === '--branch') args.branch = argv[++i]
        else if (!args.sha) args.sha = a
    }
    return args
}

async function main() {
    const args = parseArgs(process.argv.slice(2))
    if (!args.sha || !/^[0-9a-f]{7,40}$/i.test(args.sha)) {
        console.error(
            'uso: npm run fix:ai-footer -- <sha> [--yes] [--repo dono/nome] [--branch main]',
        )
        return 2
    }
    const repo =
        args.repo ??
        execFileSync(
            'gh',
            ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'],
            {
                encoding: 'utf8',
            },
        ).trim()

    // Ctrl-C reaches the running gh too; keeping node alive lets `finally`
    // restore the gates instead of dying with the branch unprotected.
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => {})

    const confirm = async () => {
        if (args.yes) return true
        const rl = createInterface({
            input: process.stdin,
            output: process.stdout,
        })
        const answer = await rl.question(
            `Trocar na ${repo}@${args.branch}? [s/N] `,
        )
        rl.close()
        return /^(y|yes|s|sim)$/i.test(answer.trim())
    }

    try {
        const result = await replaceDirtyTip({
            gh: makeGh(),
            repo,
            branch: args.branch,
            sha: args.sha,
            confirm,
        })
        if (result.status === 'cancelled')
            console.log('Cancelado, nada foi mudado.')
        return result.status === 'replaced' && !result.restoreOk ? 1 : 0
    } catch (err) {
        console.error(err instanceof Refused ? `PAROU: ${err.message}` : err)
        return 1
    }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    main().then((code) => process.exit(code))
}
