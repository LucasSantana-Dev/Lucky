# Contributing to Lucky

Thanks for working on Lucky. This file documents the small repo-specific rules that are easy to miss; everything else (style, tests, formatting) is enforced by CI and lives in code.

## Reporting bugs and requesting features

Use the GitHub issue tracker: https://github.com/LucasSantana-Dev/Lucky/issues

Issue templates guide you through the required information:

- **Bug report**: steps to reproduce, expected vs actual behaviour, Lucky version, deployment type
- **Feature request**: problem statement and proposed solution

## Getting started

```bash
git clone https://github.com/LucasSantana-Dev/Lucky.git
cd Lucky
npm install
npm run test:bot -- --testPathPatterns='your-area'
```

Per-package quick refs:

- **Bot tests**: `npm run test:bot`
- **Backend tests**: `npm run test:backend`
- **Frontend dev**: `npm run dev:frontend` (Vite)
- **Frontend e2e**: `npm run test:e2e` (Playwright)

The active backlog lives at `.claude/plans/backlog-YYYY-MM-DD.md`; the most recent file is canonical. Feature specs are local-only (untracked) under `.claude/specs/YYYY-MM-DD-*/`. Decisions of record (ADRs) are tracked at the repo root under `decisions/`. All other documentation is indexed in [docs/README.md](docs/README.md): a new page goes in the folder that fits and gets a line in that index, or `npm run verify:doc-links` (and the Doc Links check) fails.

Touching `packages/bot/src/{handlers,functions,utils}/`? Read [docs/architecture/overview.md § Internal layer boundaries](docs/architecture/overview.md#internal-layer-boundaries-bot-package) first. There's a documented (not yet lint-enforced) rule for which way imports should go and what belongs in `utils/` vs `services/`.

## Pull request checks

Branch protection on `main` requires:

- `Quality Gates` (CI/CD Pipeline: jest + lint + typecheck)
- `Security` (CI/CD Pipeline: secret scan + audit)
- `SonarCloud Code Analysis` (Quality Gate, includes ≥ 80% new-code coverage)

Plus the repo _ruleset_ (separate from legacy branch protection, visible only via `gh api /repos/.../rules/branches/main`) adds:

- `portability` (path-portability check)
- `SonarCloud Scan`
- `GitGuardian Security Checks`
- **`required_review_thread_resolution: true`**: every PR review thread must be marked Resolved before merge, even after the parent review is dismissed.

## Resolving review threads on merge

If your PR shows `mergeStateStatus: BLOCKED` while:

- all required status checks are SUCCESS,
- `reviewDecision` is empty (no `CHANGES_REQUESTED`),
- branch is up-to-date with `main`,
- no merge conflicts,

…the cause is almost always **unresolved review threads** under the ruleset. The legacy `branches/main/protection` API does not surface this rule, so it doesn't appear in `gh pr view` checks output.

**Diagnose:**

```bash
gh api graphql -f query='
  query {
    repository(owner:"LucasSantana-Dev", name:"Lucky") {
      pullRequest(number: <PR>) {
        reviewThreads(first: 50) {
          nodes { id isResolved comments(first: 1) { nodes { path body } } }
        }
      }
    }
  }' --jq '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved==false)'
```

**Fix:** mark each unresolved thread as resolved.

```bash
gh api graphql -f query='
  mutation { resolveReviewThread(input: { threadId: "PRRT_..." }) { thread { isResolved } } }'
```

Note: dismissing the parent review (`PUT /repos/.../pulls/N/reviews/REVIEW_ID/dismissals`) does **not** auto-resolve its inline threads: the threads outlive the review record. Both steps are usually required when the bot review is stale.

## Re-triggering CI after retargeting a stacked PR

`gh pr edit <N> --base main` flips the base branch but does **not** fire workflows whose trigger is `pull_request: branches: [main]`: GitHub dispatches `pull_request.edited` (which most workflows don't subscribe to), not `synchronize`. Required checks then never run on the existing head SHA and `mergeStateStatus` stays BLOCKED indefinitely.

**Fix:** push an empty commit immediately after retargeting:

```bash
git commit --allow-empty -m "ci: re-trigger workflows after PR retargeted to main"
git push origin HEAD:<branch>
```

Closing and reopening the PR works too but loses any auto-merge arming.

## Stacked PRs and `gh pr merge --auto`

`gh pr merge --auto` does **not** rebase a `BEHIND` branch when `main` advances. When a stacked PR ahead of yours lands, your PR will go BEHIND and stop being a merge candidate even if all checks were previously green. Sweep with `gh pr update-branch` after each `main` advancement, or run a small watcher script that polls and rebases on transition.

## cubic reviews

cubic is the codebase-aware AI reviewer (replaced CodeRabbit 2026-06-04; see `docs/guides/code-review-tools.md`). Trigger a review by commenting `@cubic-dev-ai review` on the PR. cubic also auto-reviews new PRs.

cubic is low-false-positive by design and does **not** flip PRs to `CHANGES_REQUESTED` on style nits, so there's no stale-review dismissal dance. If cubic posts a high-severity finding you've addressed, push the fix and re-comment `@cubic-dev-ai review` to re-run; resolve any inline threads with the thread-resolution recipe above.

## A test that cannot fail is not a test

This applies to anyone writing or reviewing a test here, human or agent. A green
test that cannot turn red is worse than a missing one, because it reads as
coverage. The November 2026 audit found `expect(true).toBe(true)` placeholders,
tests whose only assertion sat under an `if` that was never true (they asserted a
reason string the scorer no longer emits), a 500-line spec that copied
`parseDurationString` and the SoundCloud matcher instead of importing them, and a
page fixture that refetched on every render, which hid a dead refresh button.

- **Every new or changed test must have failed once.** Break the code it guards
  (flip the condition, delete the line, drop the call) and watch it go red before
  committing. Say in the PR which mutation you made. Stryker
  (`npm run test:mutation --workspace=packages/<pkg>`) does this at scale.
- **Import production code, do not copy it.** A test that reimplements the
  function passes with `src/` deleted. If the module has import-time side
  effects, extract the pure part.
- **No assertion on a literal** (`expect(true).toBe(true)`), no
  `expect(xs.length).toBeGreaterThanOrEqual(0)`.
- **An assertion under an `if` or in a `catch` is not an assertion.** Assert the
  precondition first (`expect(track).toBeDefined()`), use
  `await expect(p).rejects.toMatchObject(...)` instead of try/catch, and use
  `expect.assertions(n)` when the assertions live in a callback.
- **`toThrow()` with no argument proves nothing.** Pass the error class, message
  or regex: a TypeError from a broken mock also satisfies a bare `toThrow()`.
- **A limit needs data that reaches it.** "Caps at 200" with one row in the
  fixture passes with any cap.
- **A skip is said out loud.** Use `it.skip`/`describe.skip`, or log a line that
  starts with `PULADO:` (or `SKIPPED:`) before returning. Never return silently.
- **Fixtures must behave like the real thing.** A store mock that builds a new
  object on every call changes `useCallback` identities and makes effects refire,
  so the test passes for the wrong reason.

`scripts/verify-test-assertions.mjs` (CI step "Verify tests can fail", also
`npm run verify:test-assertions`) parses every spec and fails on the mechanical
shapes above. The only exception is a line that is reached solely when the
condition holds, marked with `// vacuo-ok: <reason>` on that line.

## Hard rules

- Never `--admin`, `--no-verify`, `--no-gpg-sign`, or force-push to `main`.
- Never delete `package-lock.json` or per-package lockfiles to "fix" install issues.
- Never commit `.env`, `*.key`, or anything matched by GitGuardian's secret patterns.
- Worktrees go under `/Volumes/External HD/Desenvolvimento/.worktrees/` if you're developing on the maintainer's machine; otherwise `~/.worktrees/lucky-*` is fine.

## Reporting security issues

See `SECURITY.md` (when present) or open a private security advisory at https://github.com/LucasSantana-Dev/Lucky/security/advisories/new.
