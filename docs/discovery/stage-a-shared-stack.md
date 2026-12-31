# Stage A discovery — shared development stack

**Ticket:** R-3 / T-2 · **Scope:** `supreme-parakeet`, `literate-lamp`, `miniature-train`
**Stage:** A — discovery only. No stack is implemented, pinned, or recommended as
adopted by this report. **Do not invent versions:** where no pin exists, this report
says so; where a version is observed in this sandbox, it is labelled as such and is
not presented as a repository pin.

## What was checked

For each repository, the current `main` tip was inspected both locally and
against the GitHub API (`git/trees/main?recursive=1`), plus a filesystem sweep
for every file that could carry a pin:

- Node: `.nvmrc`, `.node-version`, `.tool-versions`, `mise.toml` / `.mise.toml`,
  `volta.json`, `package.json` (`engines.node`)
- TypeScript: `package.json` (`dependencies` / `devDependencies.typescript`),
  `package-lock.json`, `bun.lock` / `bun.lockb`, `tsconfig*.json`
- Bun: `.bun-version`, `package.json` (`packageManager`), `bun.lock` / `bun.lockb`

## Findings — all three repositories are empty stubs

| Repository | Default branch | Tip commit | Tracked files (remote, verified) | Node pin | TypeScript pin | Bun pin |
|---|---|---|---|---|---|---|
| `mihai-ufy/miniature-train` | `main` | `aa49f4e51625bdb4510213e0a1ed12d8d18a4888` | `README.md` only (17 bytes: `# miniature-train`) | **None — no file exists** | **None — no file exists** | **None — no file exists** |
| `mihai-ufy/supreme-parakeet` | `main` | `1a4d919c9a83c2484f34e40a71a8a1d0acc4d6c7` | `README.md` only (18 bytes: `# supreme-parakeet`) | **None — no file exists** | **None — no file exists** | **None — no file exists** |
| `mihai-ufy/literate-lamp` | `main` | `00474e539137f32fba764f225446a7eed75c9887` | `README.md` only (15 bytes: `# literate-lamp`) | **None — no file exists** | **None — no file exists** | **None — no file exists** |

Evidence: `git ls-files -s` in the local clone of each repo returns exactly one
entry (the `README.md` above, with matching blob SHAs), and the GitHub API
recursive tree for `main` returns the same single entry with the same SHA in
each case. There is no `package.json`, lockfile, version file, CI config, or
any other tracked file in any of the three repositories, so there is no
configuration — range or exact — to audit and nothing to migrate.

### Local sandbox runtime (environment only — NOT a repository pin)

Observed on this throwaway container, not in any repository, and **not**
evidence for a shared pin: `node v24.22.3`, `bun 1.4.5`, `npm 11.19.1`
(`/usr/local/bin/{node,bun,npm}`). The hub sandbox's pre-installed tooling
must not be mistaken for a decision: it is not recorded anywhere in the three
repositories and may not be what any future toolchain decision chooses.

## Can a shared exact pin be identified from current evidence?

**No.** There is nothing to reconcile: no existing pins, ranges, lockfiles, or
toolchain files exist in any of the three repos, so there is no candidate
version in evidence from which a shared exact pin could be derived. Choosing
one now would be inventing a version, which this stage forbids.

Evidence still needed before Stage B can pick exact pins (owner: the human /
`plan_campaign` decision, not this discovery):

1. Intended Node major line and whether it must be an LTS line (none is
   recorded anywhere today).
2. Intended Bun role: package manager only, or also test runner / runtime —
   nothing is recorded today; the requirement names it "package manager".
3. Whether TypeScript is actually wanted in all three repos (no repo has any
   TypeScript source or `package.json` today) and which exact release.
4. Pinning mechanism per repo (e.g. `.nvmrc` / `.node-version`, `package.json`
   `engines` + `packageManager`, lockfile) — no precedent exists in any repo.

## What would need to change, per repository (Stage B, not done here)

Because no pin exists, adoption is creation, not migration — identical work in
each of the three repos, once exact versions are decided. Illustrative file
set (exact filenames/mechanism to be fixed by the Stage B decision; do not
treat the versions below as chosen — they are placeholders for the form):

| File | Purpose | Node | TypeScript | Bun |
|---|---|---|---|---|
| `.nvmrc` (or `.node-version`) | Node version for version managers | yes | — | — |
| `package.json` | `engines.node` (exact), `devDependencies.typescript` (exact), `packageManager` (exact `bun@…`) | yes | yes | yes |
| `bun.lock` | Generated lockfile pinning resolved dependency versions | — | yes (transitive) | yes |
| `.bun-version` | Bun version for Bun's own installer, if used | — | — | yes (optional) |
| `tsconfig.json` | TypeScript project config (only if TS is adopted) | — | yes | — |

Plus, per repo: an initial `package.json` itself (none exists), documentation
of the chosen pins (e.g. in `README.md`), and verification that the pinned
tooling installs and runs. Until exact versions are decided and that work is
done in each repository, **no shared exact-pin stack exists** — this report
claims none.

## Conclusion

Stage A finding: all three repositories currently have **zero** Node,
TypeScript, or Bun configuration and **zero** pins of any kind. The shared
exact-pin stack is therefore unbuilt and undecided; the next step is a
human decision on the four evidence items above, followed by Stage B
implementation per repository. This commit adds only this discovery report.
