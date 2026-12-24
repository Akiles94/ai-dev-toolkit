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

Two identical matches of the same rule in one file are one finding (the scanner's line says how many
duplicates were dropped), so accepting one accepts both, a copy added later included. A vulnerable
dependency is identified by advisory and package name, whatever the version or lockfile.

## Reports

Written to `.review/` (`reportDir`), which gets a `.gitignore` when the scan creates it.

- `security.sarif`: SARIF 2.1.0, for code scanning and editor viewers. One run per scanner that
  completed; accepted findings are marked as suppressed.
- `security.md`: counts, the new findings worst first (50 at most), and the scanners that did not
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

## From code

```ts
import { scan, getFindingsForPaths, toSarif, toMarkdown } from "@akiles94/ai-dev-toolkit/security";

const result = await scan({ root: process.cwd(), changedOnly: true });
const forThisSection = getFindingsForPaths(result, ["src/checkout/"]);
```

`scan` applies the baseline and writes nothing.
