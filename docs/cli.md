# CLI (`aidt`)

The mechanical work, done by scripts instead of tokens. The agents call these commands; they also
work on their own in any git repository, with no agent installed.

```bash
npx @akiles94/ai-dev-toolkit <command>     # no install
npm install -g @akiles94/ai-dev-toolkit    # then: aidt <command>
```

Requires Node 24 and git. No network calls, no telemetry. Exit codes: `0` ok · `1` findings
(`--check`, a broken rule, a stack not ready, a context over budget, a demo or a QA walk stopped
at a step, a demo stopped by its recording) · `2` usage or git error, a tool a demo or a walk needs
that is not installed, or an app that did not start or does not answer.

## Which changes

Every command that reads a diff takes the same source options. The default is
`<default branch>...HEAD`, like a PR.

| Option | Compares |
|---|---|
| `--base <ref>` / `--head <ref>` | `<base>...<head>`, from their merge base |
| `--staged` | Staged changes only |
| `--worktree` | Uncommitted changes, untracked files included |

## Commands

| Command | What it does |
|---|---|
| `aidt add <product\|agent>` | Copy `workflow`, `structure`, `context`, `demo`, `qa`, `retro`, or one agent alone (`reviewer`, `refiner`, `walkthrough`) into `.aidt/`, then `sync`. Never overwrites a file you have: it marks the ones that differ from this version's (an older copy, or your changes) |
| `aidt sync [--check]` | Render `.aidt/agents/*.md` for Copilot (`.github/agents/`) and Claude Code (`.claude/skills/`). `--check` fails when they are stale |
| `aidt diff [--files] [--json]` | Diff stats with tests, config, noise (lockfiles, generated, snapshots) and formatting-only changes counted apart |
| `aidt clean [paths…] [--check]` | Remove `@guide` comments from changed files; `--check` lists them and fails |
| `aidt check [--json]` | Task gates for the workflow: every section within the limit, every requirement referenced by a test |
| `aidt stack prepare` / `submit [--dry-run]` | One branch per reviewed section, each based on the previous one / push them and open one draft PR each (`gh` or `glab`) |
| `aidt structure audit [--json]` | Check the structure rules S1–S5; exceptions in `.aidt/structure.md` |
| `aidt demo render <script> [--sample]` | Record a demo script as a narrated video, its subtitles and a PR text, with no model; `--sample` renders the first scene only ([demo](demo.md)) |
| `aidt qa walk <file> [--json]` | Play a QA walk in a real browser, one context per person, and print what the app answered at each step, with no model; the app must already be running ([qa](qa.md#the-walk)) |
| `aidt retro [--json] [--since <ref\|date>] [--unshallow]` | The digest of what went wrong, where it was caught and what it cost, from git, the workflow's records and Claude Code's session records; only what is new since the last retro, «Nothing new» when nothing is. A shallow clone is fetched only with `--unshallow` ([retro](retro.md)) |
| `aidt retro mark start\|end <agent> [--session <id>]` | Record in the task's state which agent ran a step and when, so cost is split by agent |
| `aidt retro lessons <stage> [files…]` / `--check` | The project's lessons for that stage and code, within `retro.lessonsBudget` / check every entry and every load (exit 1) |
| `aidt retro close` / `reject <id> "<reason>" [evidence…]` | Remember this retro, so the next one starts here / a rejected proposal, not made again without new evidence |
| `aidt retro draft "<lesson>"` | A general lesson as the draft of a toolkit issue, refused if it holds a path, code or a name; never sent |
| `aidt context check [--json]` | What every session loads (rules files, the status) against its token budget, and the status's «Read first» paths exist ([context](context.md)) |
| `aidt walkthrough plan [--json]` | Split a change into sections of at most 300 lines, in reading order |
| `aidt walkthrough start <ref> [name]` / `finish <name>` | Check a change out in an ignored local copy under `.aidt/walkthrough/` and plan it / remove it |

## Real outputs

All from [shop-api](https://github.com/Akiles94/ai-dev-toolkit-examples).

`aidt diff` on the 893-line PR: code and tests apart, and how many sections it needs.

```text
Source: origin/main...HEAD

Code       7 files    +402 −8
Tests      5 files    +481 −2
    tests/cart.test.ts  +9 −1
    tests/orders-api.test.ts  +168 −0
    tests/orders.test.ts  +253 −0
    tests/payments.test.ts  +43 −0
    tests/products.test.ts  +8 −1

Reviewable lines: 410 · limit 300 per section → at least 2 sections
```

`aidt walkthrough plan` on the same PR: sections in reading order, tests next to their code.

```text
Walkthrough: 5 sections · 893 lines · limit 300 per section

S1  Contracts and types + Core logic · src  (297 lines)
    src/types.ts  +27 −0
    src/cart.ts  +15 −3
    src/orders.ts  +180 −0
    …
S2  Tests · tests  (263 lines)
…
```

`aidt check` at the end of the workflow example:

```text
Sections (limit 300 lines)
  ✓ S1  55 reviewable lines
  ✓ S2  10 reviewable lines
Requirements with a test: 10/10
```

`aidt structure audit` on `main`:

```text
Structure: 2 finding(s) in 5 source files
S1 · No junk drawers (1)
    src/utils.ts  junk-drawer file
S2 · One module per resource (1)
    src/types.ts  one file for the whole app: split it by feature
```

## In CI

```yaml
- run: npx @akiles94/ai-dev-toolkit sync --check     # generated agents up to date
- run: npx @akiles94/ai-dev-toolkit clean --check    # no guide comments merged
- run: npx @akiles94/ai-dev-toolkit structure audit  # when the project uses structure
- run: npx @akiles94/ai-dev-toolkit context check    # when the project uses context
```

## Configuration

`.aidt/config.json`, created by `aidt add`. The values teams change first:

| Key | Default | What |
|---|---|---|
| `limits.sectionLines` | `300` | Reviewable lines per section, for the builder, the reviewer and the walkthrough |
| `limits.exclude` | lockfiles, snapshots, generated, build output | Globs counted as noise |
| `guide.marker` | `@guide` | The marker of removable guide comments |
| `sync.harnesses` | `["copilot", "claude-code"]` | Which AI tools to generate agents for |
| `workflow.control` | `strict` | Default control level for new tasks |
| `models.agents` | `{}` | An agent's tier, over the one in its file: `{ "reviewer": "max" }` |
| `models.claude-code` | `haiku`, `sonnet`, `opus` | The model of each tier in Claude Code |
| `models.copilot` | `{}` | The model of each tier in Copilot; a tier without one uses the chat's model |
| `context.always` | `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md` | Rules files the tools load by themselves; `CLAUDE.md` `@` imports are followed |
| `context.start` | `[".aidt/status.md"]` | Files every session reads first |
| `context.budget` | `{ "always": 3000, "start": 2500 }` | Estimated tokens each layer may take before `aidt context check` fails |
| `demo.start` | none | The command that starts your app for a demo; never read from a script |
| `demo.voice` | `{ "language": "en-US", "gender": "female" }` | The demo's voice: `en-US`, `en-GB`, `es-ES`, `es-419`, `female` or `male`; or `model` for any Piper voice |
| `demo.subtitles` | `file` | `file` (a `.vtt`), `burned` (drawn into the video) or `none` |
| `demo.output` | `.aidt/demo` | Where videos go; when the render creates it, it adds a `.gitignore` |
| `demo.voices`, `demo.piper` | `~/.cache/aidt/voices`, `piper` | Where the voice models are; the Piper command |
| `qa.output` | `.aidt/qa` | Where a walk's screenshots, page texts and log go; when the walk creates it, it adds a `.gitignore` |
| `retro.recentDays` | `14` | Rewriting lines younger than this makes a commit a correction candidate ([retro](retro.md)) |
| `retro.minCases` | `3` | Under this many cases a figure says «not enough data» instead of a trend; a recorded reviewer, QA or user finding may still justify a «single evidence» proposal |
| `retro.digestBudget`, `retro.maxDiffs` | `8000`, `15` | Tokens of the digest (heaviest candidates first, the rest counted) and the candidate diffs the agent opens |
| `retro.lessonsBudget`, `retro.quietBlocks` | `1500`, `3` | Tokens an agent loads from the lessons for one task; retros a lesson stays quiet, with a check, before it may be deleted |
| `retro.maxHunks`, `retro.releaseTags` | `200`, `""` | A commit with more hunks is a bulk change; the tag pattern of releases (every tag when empty) |
| `retro.sessions`, `retro.prices` | `""`, `{}` | Claude Code's folder (`CLAUDE_CONFIG_DIR` or `~/.claude`); a dated rate card over the shipped one: `{ "date": "…", "rates": { "<model>": [fresh, cache read, cache write, output] } }` in $ per million tokens |
| `qa.origins` | `["local"]` | What a walk may reach: `local` (this machine, any port) and origins such as `https://staging.example.com`; anything else is blocked ([qa](qa.md#the-walk)) |

### Models

Each agent has a tier: `efficient`, `balanced` or `max`. The tier picks the model, per tool, so
one change in `.aidt/config.json` moves every agent of that tier. Run `aidt sync` afterwards.

```json
"models": {
  "agents": { "reviewer": "max", "refiner": "efficient" },
  "claude-code": { "efficient": "haiku", "balanced": "sonnet", "max": "opus" },
  "copilot": { "max": "Claude Opus 4.1 (copilot)" }
}
```

Here the reviewer runs on Opus in Claude Code and on the named model in Copilot, the refiner on
Haiku, and every other agent keeps its tier. Copilot model names are the ones its model picker
shows. A misspelled agent or tier makes `aidt sync` fail with the reason, so no setting is ignored
silently.
