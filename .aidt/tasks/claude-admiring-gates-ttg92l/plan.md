# Plan · retro

> Spec: [spec.md](spec.md) · Branch: `claude/admiring-gates-ttg92l` · Status: approved (29/11/2026)

## Approach

Four pieces, built in this order, because each one is useful alone and the next reads the one before:

1. **Mechanical readers, no model** (`src/retro/`): the git history, the workflow's task records and
   Claude Code's session records. They produce one **digest** (`aidt retro --json`) and the same
   digest printed as a report. So `aidt retro` already answers R1–R15 and R30 on its own, costs no tokens,
   and gives the same figures for the same history. The digest has a size budget
   (`retro.digestBudget`, default 8,000 tokens): candidates come ordered by weight and the rest are
   only counted, so what the agent reads does not grow with the history (R30).
2. **Step marks** (`aidt retro mark start|end <agent>`): each agent writes, through a command and not
   by hand, which agent ran a step and when. Session records say which model ran and how many tokens
   but not which agent, so the marks are what lets cost be split by agent (R12).
3. **A lessons layer** (`.aidt/lessons/`, read through `aidt retro lessons <stage> <files…>`): the
   project's lessons, one file per code area, each entry tagged with the stages it applies to. An
   agent loads only the entries for the area its task touches (R18). The toolkit's agent files are
   never edited.
4. **The `retro` agent and its practice**: reads the digest, the rules and the lessons; routes each
   finding to the earliest stage that could have avoided it, mechanical checks first; proposes, and
   the user approves each proposal (R16–R24).

**Cost comes from Claude Code's own record.** Each session's record holds `cost-state` entries with
the cost Claude Code computed per model (`totalCostUSD`, `modelUsage.<model>.costUSD`: what `/cost`
shows). Session and model totals are taken from there, exact. Only the split of a session between
agent steps is estimated, by each message's tokens weighted with a dated rate card, and scaled so the
parts add up to the recorded total. The report shows that gap. Where a session has no `cost-state`,
the figure is the rate card alone and says «estimated» (R10, R11).

**Discarded:**
- An agent reading the whole git history: tokens for something a script counts, and different figures
  on each run.
- Lessons appended to each agent's file: `aidt add` never overwrites, so the project would split from
  the toolkit's updates.
- A price table as the source of every cost: it goes stale with each model and would need prices this
  repository cannot verify. Claude Code's recorded cost is the measure.
- Telling the agent apart from the text of the conversation: reads the conversation (R25).
- One lessons file for everything (project A's gotchas file: 69 KB, 162 entries): every agent reads it
  all and it only grows.
- Pull request comments and CI through `gh`: out of version 1 (spec, Decisions).

## Structure

New flow `src/retro/` (imports itself and `shared` only, as `architecture.test.ts` requires).

| Path | Responsibility | New / changed |
|---|---|---|
| `src/retro/retro-history.ts` | Reads git: commits with their hunks, `blame` of the removed lines, tags | New |
| `src/retro/retro-shallow.ts` | Whether the clone is shallow and how many days of history it lacks | New |
| `src/retro/retro-corrections.ts` | From that, the corrections: age, test touched, chains, released, not traceable | New |
| `src/retro/retro-sessions.ts` | Finds and reads Claude Code's session records, only the allowed fields | New |
| `src/retro/retro-cost.ts` | Cost and time per block, agent and model; reconciliation; rate card | New |
| `src/retro/retro-mark.ts` | `retro mark`: writes a step's agent and times into the task's state | New |
| `src/retro/retro-records.ts` | Reads task states, review indexes and QA reports; joins them with the corrections | New |
| `src/retro/retro-digest.ts` | The digest: metrics, minimum sample, since-last-retro, no authors | New |
| `src/retro/retro-report.ts` | Prints the digest as a report | New |
| `src/retro/retro-store.ts` | `.aidt/retro/state.json`: last retro, rejected proposals; `close`, `reject` | New |
| `src/retro/retro-lessons.ts` | Reads the lessons layer; selects by stage and files; checks entries and budget; judges them | New |
| `src/retro/retro.command.ts` | `aidt retro [--json] [--unshallow]`, `lessons`, `mark`, `close`, `reject` | New |
| `src/retro/testing/` | Anonymised fixtures of Claude Code session records | New |
| `src/shared/config/config.ts` | `retro` settings with defaults | Changed |
| `src/shared/task/task-state.ts` | `steps` on the task state | Changed |
| `src/add/add.command.ts`, `src/cli.ts` | Install and command wiring | Changed |
| `products/workflow/templates/state.schema.json` | `steps` | Changed |
| `products/workflow/agents/{refiner,planner,builder,reviewer}.md`, `products/qa/agents/qa.md` | One line each: mark the step; read the lessons for the area | Changed |
| `products/retro/agents/retro.md` | The agent | New |
| `products/retro/practices/retro-routing.md` | Stages, mechanical first, model advice, rejected, general lessons, when to offer | New |
| `products/retro/templates/{retro-report,lesson}.md` | Report and lesson formats | New |
| `products/retro/retro.test.ts` | Content tests, like the other products | New |
| `products/context/practices/session-context.md` | Closing a block offers the retro | Changed |
| `docs/retro.md`, `README.md`, `docs/design.md`, `docs/cli.md`, `CHANGELOG.md` | Documentation | New / changed |

## Reuse

- `git()` and `GitError` (`src/shared/git/git.ts`): every git call, never through a shell.
- `readTaskState` / `writeTaskState` / `taskDir` (`src/shared/task/task-state.ts`): the steps live in
  the same `state.json` the workflow already keeps.
- `createTempRepo` (`src/shared/testing/temp-repo.ts`): fixture histories (chains, squash, tags).
- `Result` (`src/shared/result/result.ts`), `CliContext`/`print`/`UsageError`, `loadConfig` with its
  per-key merge over defaults.
- The `qa` and `demo` shape: a command that prints for a person and for `--json`, a product folder
  that `aidt add` copies, a `next:` message, an agent test in `products/<name>/`.
- `estimateTokens` lives in `src/context/` (a flow): the lessons budget needs it, and a flow cannot
  import another. It moves to `src/shared/tokens/` in S9 and `context` imports it from there.
- Not reused: `aidt check`'s requirement-test mapping (it works on a spec, not a history).

## Decisions

Proposed by the planner and approved by the user with the plan (29/11/2026).

- **Cost source** (changes R10's mechanism): Claude Code's recorded cost per session and model, the
  split between agents estimated and reconciled to it. Discarded: tokens × a price table as the
  measure. **R10 is reworded** to «cost is what Claude Code recorded for the session, split between
  agents by their tokens; where it recorded none, tokens × a dated rate card, shown as estimated; a
  rate card older than 90 days warns; a model with no rate shows its tokens and "unpriced"».
- **R19 read as a per-task load budget**: what an agent loads for its task has its own budget
  (`retro.lessonsBudget`, default 1,500 tokens), checked by `aidt retro lessons --check`.
  `aidt context check` is unchanged: its layers are the rules files and the status, and the lessons
  are read on demand. Discarded: a third layer in `context`, which would load them every session.
- **Lessons layout:** `.aidt/lessons/<area>.md` plus `.aidt/lessons/general.md`; each entry has an
  id, the stages it applies to (`refine`, `plan`, `build`, `review`, `qa`), the files or folders it
  is about, its evidence, its date and what would show it worked. Existing files like project A's
  gotchas file are read as they are (R7) and not migrated; new lessons go to the layer.
  Discarded: one file per agent (one mistake often feeds several stages).
- **Step marks by command** (`aidt retro mark start|end <agent>`), called by each agent. Discarded:
  reading slash commands from the conversation.
- **The `retro` agent runs on tier `balanced`**: it reads a digest, not the history. Its cost is
  measured in S13 and the page says whether `max` is worth it.
- **What counts as a correction candidate** (R2): a commit that rewrites lines written less than
  `retro.recentDays` (default 14) before, or lines already in a release. A subject that says `fix` is
  a hint that sorts candidates, never a condition. A commit with more than `retro.maxHunks` hunks
  (default 200) is a bulk change and is not analysed. The report calls them candidates: the agent
  reads them, the report does not accuse.
- **Found by S13's real run, decided by the maintainer (30/11/2026):** a `fix` with no production
  line to trace (it only adds lines, or only changes Markdown such as prompts) is «not traceable»,
  counted and never dropped (R4). A chain links one `fix` to another only: rewriting the same day's
  lines is how a block is built, and on ai-dev-toolkit any-candidate links gave «chain 15» and lost
  the five `fix(qa)`. Candidates still never depend on the subject (R2). Discarded: «lines of
  another day», which loses that same-day chain.
- **Releases are tags.** With a pattern in `retro.releaseTags` (default every tag). No tags: «no
  releases found». A release-prep commit is not a release.
- **Session records are found** under Claude Code's folder (`CLAUDE_CONFIG_DIR` or `~/.claude`,
  overridable with `retro.sessions`), only in the folders of this repository and its worktrees.
- **Rate card:** versioned in the repository, dated, one row per model with fresh input, cache read,
  cache write and output; overridable in `retro.prices`. The builder takes the rows from Anthropic's
  published prices and records the date and source.
- **The retro's cost is bounded** (R30): `retro.digestBudget` (default 8,000 tokens) for the digest
  and `retro.maxDiffs` (default 15) for the candidate diffs the agent opens. Discarded: no limit.
- **Nothing of a private project is published without the maintainer's yes** (R28): this repository
  and the examples are public. Fixtures are made up or anonymised, never copied from a project, and
  S13 shows the second project's run only as far as the maintainer agrees.

## Sections

| # | Name | Intent | Main files | Est. lines | Covers |
|---|---|---|---|---|---|
| S1 | Reading the history | Commits with hunks, blame of removed lines, tags (278 lines built) | `retro-history.ts` | ~280 | R2 |
| S1b | Shallow clones | Whether the clone is shallow and how many days are missing | `retro-shallow.ts` | ~70 | R5 |
| S2 | The corrections | Candidates, age, test touched, chains, released, not traceable | `retro-corrections.ts` | ~250 | R1, R2, R3, R4 |
| S3 | Session records | Find the folders, read only the allowed fields | `retro-sessions.ts`, fixtures | ~150 | R11, R25 |
| S4 | Step marks | `retro mark`, `steps` in the state and its schema, one line in each agent | `retro-mark.ts`, schema, 5 agents | ~110 | R12 |
| S5 | Cost and time | Recorded cost per model, split by window, reconciled, unpriced | `retro-cost.ts` | ~230 | R9, R10, R11, R12 |
| S6 | Workflow records | Task states, review indexes, QA reports; who caught each, passes, escaped; lessons that existed | `retro-records.ts` | ~260 | R6, R7 |
| S7 | The digest | Figures with n and source, minimum sample, no authors, a size budget | `retro-digest.ts`, `shared/tokens` | ~230 | R13, R14, R30 |
| S7b | The report and the command | `aidt retro [--json] [--unshallow] [--since]` and `retro mark` | `retro-report.ts`, `retro.command.ts` | ~190 | R1, R5 |
| S7c | Cost per defect and model advice | Cost of a defect by the stage that caught it; tier advice with before and after | `retro-advice.ts` | ~200 | R15, R21 |
| S8 | Retro memory | The last retro and the rejected proposals: `close`, `reject`, what is new since | `retro-store.ts` | ~90 | R8, R22 |
| S9 | The lessons layer | Format, selection by stage and files, budget, judging, general-lesson draft | `retro-lessons.ts`, `shared/tokens` | ~240 | R18, R19, R20, R23 |
| S10 | The agent and its practice | `retro.md`, routing, mechanical first, model advice, offering | `products/retro/` | ~290 | R16, R17, R21, R22, R23, R24, R29, R30 |
| S11 | Install and wiring | `aidt add retro`, help, config keys (`retro.*`, with `digestBudget` and `maxDiffs`), sync for both tools | `add.command.ts`, `cli.ts`, `config.ts` | ~90 | R26 |
| S12 | Documentation | `docs/retro.md`, README, design, cli, CHANGELOG, block-close offer | docs | ~280 | R24, R27 |
| S13 | The two real runs | ai-dev-toolkit (git only) and the examples repository (full records); the agent's cost measured | docs, examples | ~120 | R28 |

About 2,520 production lines in 14 sections, 14 PRs in a stack. Tests are not counted.

### S1 · Reading the history

- **Goal:** the git facts the analysis needs, read once: non-merge commits with their hunks (tests,
  documentation, lockfiles and generated files left out), `blame` for the removed lines of each hunk
  (whitespace and moves ignored; one `git blame` per file and commit), and the tags. The first plan
  also put the shallow state here; with it the section was 336 lines, so it moved to S1b.
- **Depends on:** —
- **Done when:** on a temp repository with a known history, each removed line is traced to the commit
  that wrote it. Measured on a 779-commit history: 10.8 s with 8 blames at a time (23.2 s with 1);
  `retro.maxHunks` stays at 200 (it leaves out 12 commits, 1.5%).

### S1b · Shallow clones

- **Goal:** `readShallow`: whether the clone is shallow, the date of its oldest commit and how many
  days before it the project began. The first commit is asked of `origin` with a commits-only fetch
  (`--filter=tree:0`) into a temporary bare repository that is deleted afterwards: nothing is fetched
  into the project and no file content is downloaded. If origin cannot be reached the span is
  «unknown», never guessed.
- **Depends on:** S1
- **Done when:** a depth-1 clone of a temp repository with a known first date reports the missing
  days, fetches nothing into the clone, and reports «unknown» when origin is out of reach.

### S2 · The corrections

- **Goal:** from S1's facts, the candidates with their age, whether a test changed, the chains (a
  correction whose corrected lines were themselves a correction), whether the lines were in a release,
  and the «not traceable» ones. No author appears in any value.
- **Depends on:** S1
- **Done when:** the fixture of ai-dev-toolkit's shape gives the chain of five, the four corrections
  without a test and the four not traceable; a commit with no `fix` that rewrites yesterday's lines is
  a candidate.

### S3 · Session records

- **Goal:** find this repository's records (and its worktrees') and read, line by line, only the model,
  the four token counts, the time, the branch, the session id, `isSidechain` and `cost-state`. A
  version tag of the record's format is kept. A line that does not parse is counted, not fatal.
- **Depends on:** —
- **Done when:** a fixture record with sentinel text in every message gives the numbers and none of the
  text; a folder that is not this repository's is never opened.

### S4 · Step marks

- **Goal:** `aidt retro mark start <agent>` and `mark end <agent>` write `{agent, startedAt, endedAt,
  sessionId}` into the task's `steps`. The schema gains `steps`. Each of the five agents gets the one
  line that calls it first and last, and the line that reads `aidt retro lessons <stage> <files>`.
- **Depends on:** —
- **Done when:** the command writes and closes a step; `agents.test.ts` fails on an agent without
  the lines; the state keeps every other field it had.

### S5 · Cost and time

- **Goal:** per block, agent and model: tokens, recorded cost, estimated split between step windows
  reconciled to the recorded total, the gap shown, time. A model switch inside a step is priced per
  message. «Unpriced» and «incomplete» are values, not zeros.
- **Depends on:** S3, S4
- **Done when:** a fixture with two models and two windows gives each window's share and the parts add
  up to `costUSD`; a model with no rate shows tokens and «unpriced».

### S6 · Workflow records

- **Goal:** read `state.json`, `review/index.md`, the section guides and `qa/*.md` by their templates:
  passes to PASS, findings by severity, who caught each, and which corrections hit code a PASS had
  covered. A file that does not parse is listed, not skipped. The rules and lessons files the project
  has are scanned for the paths they cite, to say which corrections a lesson already covered.
- **Depends on:** S2
- **Done when:** project A's task folder shape gives its passes and findings; a project with no
  `review/` gives «not available»; a correction on a file a lesson cites is «a lesson existed».

### S7 · The digest and the report

- **Goal:** one digest from S2, S5 and S6: figures with their `n` and source, «not enough data» under
  `retro.minCases` (default 5), cost per defect by stage when both exist, model advice only with
  measured data, no authors, and a size budget (`retro.digestBudget`): the heaviest candidates first,
  the rest only counted. `aidt retro` prints it and `--json` gives it; `--since <ref|date>` limits it.
- **Depends on:** S2, S5, S6
- **Done when:** a history with more candidates than the budget holds the heaviest and says how many
  more were counted. (Split at the build: the command is S7b, cost per defect and model advice S7c.)

### S7b · The report and the command (split from S7 at the build, 30/11/2026)

- **Goal:** `aidt retro` prints the digest for a person and gives it with `--json`; `--unshallow`
  fetches the missing history only when asked, `--since <ref|date>` limits it; `aidt retro mark
  start|end <agent>` writes the step (S4).
- **Depends on:** S7
- **Done when:** `aidt retro` on a git-only temp repository prints a report; a shallow clone is
  fetched only with `--unshallow`.

### S7c · Cost per defect and model advice (split from S7 at the build, 30/11/2026)

- **Goal:** what a defect cost at the stage that caught it, only when both cost and defects are
  measured (R15); tier advice per agent only with measured cost and results, both ways, and after a
  change the passes and escaped defects before and after, proposing to undo it when they did not drop
  (R21).
- **Depends on:** S7, S7b
- **Done when:** a stage without cost or without defects shows «not measured»; an agent never
  corrected in 8 tasks gets `efficient`; a raised tier with no drop is proposed back with its extra cost.

### S8 · Retro memory

- **Goal:** `.aidt/retro/state.json` with the date and commit of the last retro and the rejected
  proposals. `aidt retro close` writes the first, `aidt retro reject <id> "<reason>"` the second;
  the next `aidt retro` examines only what is new and says so when nothing is.
- **Depends on:** S7
- **Done when:** `aidt retro` run twice says «nothing new» the second time; a rejected proposal is
  not listed again unless there is new evidence.

### S9 · The lessons layer

- **Goal:** `aidt retro lessons <stage> [files…]` prints the entries for that stage and those files
  and the general ones, within `retro.lessonsBudget`; `--check` refuses an entry without id, stages,
  evidence, date or its sign of success; judging marks «did not work» (the mistake came back) and
  «can be deleted» (quiet for `retro.quietBlocks`, default 3, with a mechanical check); a general
  lesson's issue draft is refused if it holds a path, a name or code of the project.
  `estimateTokens` moves to `src/shared/tokens/`.
- **Depends on:** S7, S8
- **Done when:** 162 generated entries and a task on one folder load only that folder's and the
  general ones; a draft with a repository path is refused.

### S10 · The agent and its practice

- **Goal:** `retro.md` (reads the digest, the rules and the lessons; asks the user before each
  change), `retro-routing.md` (the stages table, mechanical first, how model advice is justified and
  checked afterwards, rejected proposals, general lessons, when to offer), the report and lesson
  templates. The agent opens at most `retro.maxDiffs` candidate diffs (R30). Its `writes` list
  excludes every agent file of the toolkit.
- **Depends on:** S7, S8, S9
- **Done when:** `products/retro/retro.test.ts` passes: frontmatter parses, `writes` holds no agent
  file, the practice names each stage and the mechanical-first rule.

### S11 · Install and wiring

- **Goal:** `aidt add retro` copies `agents`, `templates`, `practices` and prints `next:`; `aidt` help
  lists the command; `retro` keys in the config defaults (`recentDays`, `maxHunks`, `minCases`,
  `quietBlocks`, `lessonsBudget`, `releaseTags`, `sessions`, `prices`); sync renders for Claude Code
  and Copilot.
- **Depends on:** S10
- **Done when:** `aidt add retro` on a project with its own edited `reviewer.md` leaves it unchanged.

### S12 · Documentation

- **Goal:** `docs/retro.md` in the shape of the other products' pages (what it does step by step, the
  digest, the lessons layer, cost and model, limits); the README's quick start, table and cost table;
  `docs/design.md` §5.4e and the config; `docs/cli.md`; the CHANGELOG. The closing step of
  `products/context/practices/session-context.md` offers the retro.
- **Depends on:** S11
- **Done when:** a content test finds each page, row and section; links resolve.

### S13 · The two real runs

- **Goal:** run `aidt retro` and the agent on ai-dev-toolkit (git only) and on the public examples
  repository (full workflow records), keep both in full in the examples repository, and put their
  measured cost and time in the page, saying how they were measured. Changed at the build
  (01/12/2026, the maintainer): the second run is a public project instead of the private one, and
  the agent runs in a separate cloud session with no one answering (it writes its proposals and
  stops), not `claude -p` with approvals typed by hand.
- **Depends on:** S12
- **Done when:** the page shows both runs with figures; `npm run verify` is green.

## Tests

Tests name the requirement they cover (`R2: …`), as `aidt check` expects.

| Req | Test (file › name) | Level | Section |
|---|---|---|---|
| R1 | `src/retro/retro.command.test.ts › R1: a repository with only git history gets a report` | integration | S7b |
| R2 | `src/retro/retro-corrections.test.ts › R2: a commit without "fix" that rewrites yesterday's lines is a candidate` | unit | S2 |
| R2 | `src/retro/retro-history.test.ts › R2: each removed line is traced to the commit that wrote it` | integration | S1 |
| R3 | `src/retro/retro-corrections.test.ts › R3: age, test touched, chain and released` | unit | S2 |
| R4 | `src/retro/retro-corrections.test.ts › R4: a commit that only adds lines is counted as not traceable` | unit | S2 |
| R5 | `src/retro/retro-shallow.test.ts › R5: a shallow clone says how many days are missing` | integration | S1b |
| R5 | `src/retro/retro.command.test.ts › R5: --unshallow fetches; without it nothing is fetched` | integration | S7b |
| R6 | `src/retro/retro-records.test.ts › R6: passes, findings and who caught each; a missing record is not zero` | unit | S6 |
| R7 | `src/retro/retro-records.test.ts › R7: a correction on a file a lesson cites is "a lesson existed"` | unit | S6 |
| R8 | `src/retro/retro-store.test.ts › R8: only what is new since the last retro; nothing new says so` | integration | S8 |
| R9 | `src/retro/retro-cost.test.ts › R9: tokens, cost and time per block, agent and model` | unit | S5 |
| R10 | `src/retro/retro-cost.test.ts › R10: totals are the recorded cost; unpriced shows tokens; an old rate card warns` | unit | S5 |
| R11 | `src/retro/retro-sessions.test.ts › R11: no records says what is missing and shows no estimate as a measure` | unit | S3 |
| R12 | `src/retro/retro-mark.test.ts › R12: start and end are written to the task's state` | unit | S4 |
| R12 | `src/retro/retro-cost.test.ts › R12: a model switch inside a step is priced message by message` | unit | S5 |
| R13 | `src/retro/retro-digest.test.ts › R13: 3 cases under a minimum of 5 say "not enough data" and list the 3` | unit | S7 |
| R14 | `src/retro/retro-digest.test.ts › R14: digest and report contain no author name or email` | unit | S7 |
| R15 | `src/retro/retro-advice.test.ts › R15: cost per defect by stage only when both are measured` | unit | S7c |
| R16 | `products/retro/retro.test.ts › R16: the practice routes each finding to the earliest stage` | content | S10 |
| R17 | `products/retro/retro.test.ts › R17: the practice asks for a mechanical check first` | content | S10 |
| R18 | `src/retro/retro-lessons.test.ts › R18: a task gets only the lessons of the code it touches` | unit | S9 |
| R18 | `products/retro/retro.test.ts › R18: the agent writes no agent file of the toolkit` | content | S10 |
| R19 | `src/retro/retro-lessons.test.ts › R19: an entry without its fields is refused and a load over budget fails` | unit | S9 |
| R20 | `src/retro/retro-lessons.test.ts › R20: a repeated mistake is "did not work"; a quiet one with a check can be deleted` | unit | S9 |
| R21 | `src/retro/retro-advice.test.ts › R21: tier advice only with measured data, both ways, with before and after` | unit | S7c |
| R22 | `src/retro/retro-store.test.ts › R22: a rejected proposal is saved with its reason and not proposed again` | unit | S8 |
| R23 | `src/retro/retro-lessons.test.ts › R23: a general lesson's draft with a path, a name or code is refused` | unit | S9 |
| R24 | `products/retro/retro.test.ts › R24: the practice offers the retro at block close and never mid-task` | content | S10 |
| R24 | `products/context/context.test.ts › R24: closing a block offers the retro` | content | S12 |
| R25 | `src/retro/retro-sessions.test.ts › R25: conversation text in a record never reaches the output` | unit | S3 |
| R26 | `src/cli.test.ts › R26: add retro installs and leaves the project's own reviewer.md unchanged` | integration | S11 |
| R27 | `products/retro/retro.test.ts › R27: the page, the README row, the design section, cli.md and the CHANGELOG exist` | content | S12 |
| R28 | `products/retro/retro.test.ts › R28: the page shows both runs with cost and how it was measured` | content | S13 |
| R29 | `products/retro/retro.test.ts › R29: the agent, templates and practice parse like the other products'` | content | S10 |
| R30 | `src/retro/retro-digest.test.ts › R30: the digest stays within its budget and counts the rest` | unit | S7 |
| R30 | `products/retro/retro.test.ts › R30: the agent opens at most maxDiffs candidate diffs` | content | S10 |

## Assumptions

- Claude Code writes `cost-state` and per-message `usage` in its session records as seen in version
  2.1.x, and `cost-state` is cumulative within a session (its last entry is the total). The format is
  not documented by Anthropic.
- A session's records are in a folder named after the working directory; worktrees have their own.
- The people who run the agents use Claude Code for the cost figures; Copilot users get the rest of
  the report and «unknown» for cost (spec, Decisions).
- A section's `commit` and `PASS` in `state.json` say which code a reviewer passed.

## Risks

- **The record's format can change.** The parser reads only named fields, counts what it cannot read
  and degrades to «unknown» (R11) instead of failing. Fixtures keep the version they came from, and a
  change of format shows up as a test to update, not a wrong figure.
- **Blame on a long history is slow.** One pass per hunk over a few hundred commits took seconds in
  the prototype; it grows with the history. Mitigations: since-last-retro windows, `maxHunks`, and a
  progress line. S1 measured it on a long private history (779 commits, 18,439 hunks): 10.8 s at 8 blames at a time, about 0.6 ms per hunk, so it grows linearly with the history. The cap stays at 200: it leaves out 1.5% of the commits, which hold 37% of the removed lines, the bulk changes.
- **Candidates are not verdicts.** A refactor of yesterday's lines looks like a correction. The report
  says «candidates» and the agent reads them before concluding anything.
- **Squashed or rebased history** makes every age 0: it says so and still gives tests and chains.
- **Privacy.** The records hold conversations and code. A test with sentinel text asserts nothing but
  numbers, models, times and branch names comes out (R25).
- **Windows and macOS.** The records folder name and `blame` output on CRLF files differ: CI runs the
  tests on both and S1 and S3 have a case for each.
- **Examples repository** (S13): `Akiles94/ai-dev-toolkit-examples` is not among this session's
  repositories; it needs to be added, or the maintainer copies the outputs there.
- **A real model run** (S13): measuring the agent's cost needs Claude Code run once on each project.
- **Publishing.** This repository and its examples are public and project A is private. Fixtures
  are made up or anonymised, and the S13 page shows project A's run only as far as the maintainer
  agrees; the commit that first added the spec and plan (`8eda14f`) named project A and stays in the
  branch's history until the maintainer decides what to do with it.
- **Size.** S10 and S12 are the largest; the builder re-splits one that goes over 300 lines before
  asking for its approval.
