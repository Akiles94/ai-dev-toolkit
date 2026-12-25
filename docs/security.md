# Security scan (`aidt security scan`)

Runs [Semgrep](https://semgrep.dev), [Trivy](https://trivy.dev) and
[Gitleaks](https://github.com/gitleaks/gitleaks), merges what they report into one list, and fails
only on findings the project has not already accepted. No model is involved.

## What it does not do

This is the deterministic layer only. Read this before trusting a passing scan.

- **No claim of exhaustive coverage.** A pass means these tools, with these rules, reported nothing
  new at or above your threshold.
- **No cross-file analysis.** Semgrep Community Edition is intraprocedural: it does not follow data
  from one function or module to another.
- **No authorization or business-logic review.** Comparing findings with the spec and plan is
  planned for a later version.
- **No dynamic testing** (DAST, agentic pentesting), **no autofix**, no rule authoring.
- **TypeScript and JavaScript presets only.** Other languages need your own rule sets.
- **Secrets are looked for in the files as they are now,** not in the git history.

## Install the scanners

`aidt` never installs them and ships none of them: each is run as a separate program.

| Scanner | Supported | Install |
|---|---|---|
| Semgrep | 1.x | `pipx install semgrep` |
| Trivy | 0.50 or newer, below 1.0 | [instructions](https://trivy.dev/latest/getting-started/installation/) |
| Gitleaks | 8.22 or newer, below 9 | [instructions](https://github.com/gitleaks/gitleaks#installing) |

A scanner that is not installed is skipped, with the line that installs it. A version outside the
range is reported as failed: better than reading its output wrong.

**Network.** `aidt` itself sends nothing. Semgrep downloads the preset rule sets from
`semgrep.dev` (a `--config` that is a file in your repository needs no network), and Trivy downloads
its vulnerability database. Metrics, telemetry and version checks are turned off.

## Use

```bash
aidt security scan                                  # the whole project
aidt security scan --changed-only                   # files changed since origin/main (or main)
aidt security scan --changed-only --base release    # …or since another ref
aidt security scan --update-baseline                # accept what is there today
```

| Exit code | Meaning |
|---|---|
| `0` | The scan completed and nothing new reaches the threshold |
| `1` | The scan completed and found something new at or above `failOn` |
| `2` | The result cannot be trusted: a scanner failed or timed out, none ran, the config or the baseline is invalid, or git failed |

Never treat `2` like `1`, and do not hide either with `continue-on-error`.

## Start on an existing project

The first scan of a real codebase finds a lot. Accept it, then fail only on what is new:

```bash
aidt security scan --update-baseline
git add .aidt/security/baseline.json
```

- The baseline is committed, so accepting a finding is a diff someone reviews. Write why in the
  entry's `note`; the tool keeps it.
- Run `--update-baseline` again after fixing things: the fixed entries are removed and counted as
  «resolved». Entries of a scanner that did not run are kept.
- Accept a leaked secret only if it is not a real one. A real one is revoked and rotated.

A finding is identified by its scanner, rule, file and matched lines, not by its line number: code
added above, or a new indentation, does not make it new. It does become new when:

- a formatter breaks a line **where there was no space** (`run(a)` into `run(`, `a`, `)`), or adds
  or removes punctuation such as a trailing comma;
- the file is renamed.

Alike matches of a rule in one file are told apart by their order, so a copy of an accepted line is a
new finding. Order is all that separates them: a copy added **above** the accepted one takes its
place, and the report points at the one below. A vulnerable dependency is identified by advisory and
package name, whatever the version or lockfile (the scanner's line says how many duplicates were
dropped).

## Reports

Written to `.review/` (`reportDir`), which gets a `.gitignore` when the scan creates it.

- `security.sarif`: SARIF 2.1.0, for code scanning and editor viewers. One run per scanner that
  completed; accepted findings are marked as suppressed.
- `security.md`: counts, then the new findings worst first: those in the code and the secrets (50 at
  most), then the dependencies, one row per package (50 at most). Last, the scanners that did not
  complete. The `reviewer` agent reads it.

Secrets Gitleaks finds are replaced by `REDACTED` everywhere, and Semgrep rules about credentials
are reported without their code. The baseline stores a truncated hash that includes the secret's
line: for a short or guessable password, treat the baseline as sensitive.

## Changed-only

The files are those of `git diff <base>...HEAD`: added, copied, modified or renamed, so commit
first. In CI, fetch the base branch (`fetch-depth: 0`).

**Trivy always scans the whole project.** A vulnerable transitive dependency has nothing to do with
which files changed, so a pull request can fail for an advisory published since the last scan.

## What is scanned

Every file git lists (tracked, and new ones not ignored), a `.env` that is not ignored included.
Ignored files and submodules are not. Semgrep also applies its own
[`.semgrepignore`](https://semgrep.dev/docs/ignoring-files-folders-code), which by default skips
test folders. Trivy reads lockfiles: a `package.json` without one reports nothing, and development
dependencies need `"extraArgs": ["--include-dev-deps"]`.

## Configuration

The `security` key of `.aidt/config.json`. Everything is optional; a misspelled setting is an error.

```json
{
  "security": {
    "preset": "next",
    "failOn": "high",
    "scanners": { "trivy": { "extraArgs": ["--include-dev-deps"] } }
  }
}
```

| Key | Default | What |
|---|---|---|
| `preset` | `node` | Semgrep rule sets: `node`, `react` (adds React), `next` (adds Next.js) or `none` |
| `scanners.<id>.enabled` | `true` | `semgrep`, `trivy`, `gitleaks` |
| `scanners.<id>.extraArgs` | `[]` | More arguments for that program |
| `scanners.semgrep.configs` | the preset's | Rule sets or rule files, instead of the preset |
| `include` | every file | Globs of the files to scan (not for Trivy) |
| `exclude` | `node_modules`, `dist`, `build`, `coverage`, `.next` | Globs left out; yours replace these |
| `failOn` | `high` | `critical`, `high`, `medium`, `low`, `info` or `never` |
| `baselinePath` | `.aidt/security/baseline.json` | Inside the repository |
| `reportDir` | `.review` | Inside the repository |
| `timeoutMs` | `300000` | Per scanner |
| `concurrency` | `3` | Scanners running at once |
| `base` | `origin/main`, then `main` | What `--changed-only` compares against |

## Measured

One run over [OWASP NodeGoat](https://github.com/OWASP/NodeGoat) at `c5cb68a`, a deliberately
vulnerable Express app (about 2,000 lines of JavaScript), with the default configuration, Semgrep
1.190.0, Trivy 0.77.0 and Gitleaks 8.30.1. One small JavaScript project: expect other numbers on
yours.

| | Result |
|---|---|
| Time | 7 to 17 s |
| Findings | 124: 11 critical, 65 high, 39 medium, 9 low |
| By scanner | Trivy 96 (35 packages, 94 with a fix), Semgrep 25, Gitleaks 3 |
| Failing the default gate | 76, of which 66 are dependencies |
| Two runs, same code | identical fingerprints |
| After `--update-baseline` | 0 new, exit 0 |
| After Prettier rewrote 23 files | 118 of 124 still accepted; 6 medium cookie findings came back as new |
| A new `eval` on a branch, `--changed-only` | caught, exit 1, 5.5 s |
| A copy of an accepted line, in the same handler | caught, exit 1 |

**Against what NodeGoat plants.** Reading its code gives 20 weaknesses outside dependencies. The
scan reported 4: the `eval` injection, the open redirect, the session cookie settings and the
committed private key. Only the `eval` and the key fail the default gate.

- Missed, although a pattern could find them: NoSQL injection, SSRF, ReDoS, disabled HTML
  escaping, no CSRF protection, no security headers, plain HTTP, the secrets written in
  `config/env/all.js`, log injection.
- Missed, and they need to know what the app is for: access to another user's data, a missing role
  check, plain-text passwords and personal data, user enumeration, weak password rule, session
  fixation.
- Adding `p/javascript`, `p/security-audit` or `p/expressjs` found none of them.
- The `eval` rule fires inside an Express handler. The same line in a helper function that only takes
  `req` was not reported.

**Noise in the code findings.** Of the 28 from Semgrep and Gitleaks, about 10 are worth acting on,
5 are debatable (commented-out password hashes, keys of a test tool) and 13 are noise for this app
(unpinned GitHub Actions, links in tutorial pages, cookie domain and path).

**Known limits seen in this run.**

- Trivy reported 12 more installed copies of advisories already listed (another version of the same
  package); only one version of each is shown.
- Semgrep could not fully analyse 10 HTML templates.
- Development dependencies are not scanned. Trivy run directly with `--include-dev-deps` goes from
  96 unique findings to 236.

## From code

```ts
import { scan, getFindingsForPaths, toSarif, toMarkdown } from "@akiles94/ai-dev-toolkit/security";

const result = await scan({ root: process.cwd(), changedOnly: true });
const forThisSection = getFindingsForPaths(result, ["src/checkout/"]);
```

`scan` applies the baseline and writes nothing.
