# AI Dev Toolkit: design

Status: draft v0.1 · 2026-10-29

## 1. Principles

1. **The developer decides, the AI types.** Every agent ends at an approval point. Nothing moves forward without an explicit "ok".
2. **Small units.** Work, code and review happen in sections of ~300 production lines. The section is the unit of build, review and delivery.
3. **Specs as documentation.** `spec.md` (what) and `plan.md` (how) are committed with the code. They are the living record of each change.
4. **Deterministic first.** Anything mechanical (diffs, line counts, cleanup, coverage, git) is a script, not a prompt. Cheaper, faster, reliable.
5. **Agnostic.** One canonical definition, rendered to each AI tool. No lock-in to a vendor or model.
6. **You own the files.** The CLI copies plain files into your repo (shadcn-style). Edit anything. No runtime dependency.
7. **No questions for the sake of it.** Agents ask only what is genuinely unclear or not already defined by the project or profile.

## 2. Products

Each product is independent and installable alone. The `refiner`, the `reviewer` and the `walkthrough` are also installable alone (`aidt add refiner`, `aidt add reviewer`, `aidt add walkthrough`): the refiner then ends at the approved spec, the reviewer reviews a branch against its ticket when there is no spec (§5.4), and the walkthrough guides a developer through someone else's large PR (§5.4b). The `qa` and the `demo` are installed only alone (`aidt add qa`, `aidt add demo`) and run only when asked (§5.4c, §5.4d); both read the same notes on how to run and use the product, `.aidt/app.md`.

| Product | Contents | Depends on |
|---|---|---|
| `workflow` | `refiner`, `planner`, `builder`, `reviewer` agents + scripts; `walkthrough` agent for other people's PRs | — |
| `structure` | Code organisation: common rules, 3 levels, stack presets, `aidt structure audit`, `architect` agent (§6c) | — (the workflow reads it if present) |
| `init` | Guided creation of project AI files | — |
| `profile` | Guided creation of the developer profile | — |
| `docs` | Living docs for people (business flows + reference), checked in CI | [`living-docs`](https://github.com/Akiles94/living-docs) (npm, TS only) |
| `context` | What every new session reads, in layers with a budget checked by `aidt context check`; the status as a snapshot and how a block closes (§6d). Code knowledge for agents (cross-module flows, invariants/gotchas) from easy-repo-context when present (§5.5) | — (optional: [`easy-repo-context`](https://github.com/Akiles94/easy-repo-context), npm, TS/JS, Python, Go) |

`living-docs` and `easy-repo-context` remain independent packages. The toolkit installs/configures them and plugs them into the workflow (§5.5). They do not replace each other: `docs` is for people, `context` is for agents. The state of the work (status, closing a block, the budget) is the toolkit's own; what is known about the code is easy-repo-context's.

v0 scope: **`workflow`** and **`structure`**. Then **`context`** (§6d) and the **`demo`** agent (§5.4d) in 0.5.0, and the **`qa`** agent (§5.4c) in 0.6.0. `review`, `init` and `profile` follow.

## 3. Layout

### In a project
```
AGENTS.md                      ← project rules (source of truth, open standard)
.aidt/
├── config.json                ← toolkit config for this project (committed)
├── agents/                    ← canonical agent definitions (editable)
├── templates/                 ← spec, plan, review templates (editable)
├── practices/                 ← sustainable code, static analysis, session context, plan check
├── structure.md               ← this project's structure (`structure` product)
├── structure/                 ← common rules, levels, stack presets
├── status.md                  ← where the work stands now (`context` product, §6d)
├── app.md                     ← how to run and use this product (`qa` and `demo` agents)
└── tasks/
    ├── README.md              ← index of every task: one row each, where its record lives
    └── <branch-name>/
        ├── spec.md            ← refiner output
        ├── plan.md            ← planner output
        ├── review/
        │   ├── index.md       ← stack overview in reading order
        │   └── s01-<slug>.md  ← one guide per section / PR
        ├── qa/
        │   ├── <mode>-<slug>.md ← one report per QA pass
        │   └── walks/<slug>.json ← the steps `aidt qa walk` plays (screenshots are not committed)
        ├── demo/
        │   └── <slug>.json    ← the demo's script (the video itself is not committed)
        ├── summary.md         ← the block's record when it closes (§6d)
        └── state.json         ← progress (resumable)
```
Harness-specific files (`.github/agents/…`, `.claude/agents/…`, `CLAUDE.md` importing `AGENTS.md`) are **generated** from `.aidt/agents/` by `aidt sync`. They are outputs, never edited by hand. `sync` removes the generated files of agents that no longer exist (recognised by the banner right after their frontmatter, and only those rendered from the agents folder being synced, so `--from` never removes the others) and drops a `handoff` whose target agent is not installed.

### For the developer
```
~/.aidt/
├── profile.md                 ← personal preferences (TS, coverage, architecture…)
└── config.json                ← personal overrides (models, limits)
```
Versionable with git to sync across machines.

## 4. Rule layers

Resolved in this order (first wins):

| Layer | Where | Wins on |
|---|---|---|
| Task | `spec.md`, `plan.md` | Decisions made for this task |
| Project | `AGENTS.md`, `.aidt/config.json` | Conventions, stack, structure, naming |
| Profile | `~/.aidt/profile.md`, `~/.aidt/config.json` | Anything the project does not define |
| Defaults | Toolkit | Everything else |

Conflict rule: **the profile never overrides the project; it can only propose.** Example: profile says "TypeScript", project is legacy JS → code is JS, the planner offers progressive TS migration as an option.

## 5. The workflow

### 5.1 Refiner (what)
- **Input:** ticket (any source: URL, text, issue) or a prompt.
- **First step:** branch. If the current branch is the default branch or unrelated, ask for/propose a name (`<type>/<ticket>-<slug>`) and create it before anything else.
- **Asks:** business questions only. No technical topics.
- **Output:** `spec.md`. Gate: no open questions; user approves.

### 5.2 Planner (how)
- **Input:** `spec.md` + repo + rule layers. Does not read the refining conversation.
- **Asks:** only what is not already defined. Typical: approach and trade-offs, placement and structure, naming, reuse of existing code ("there's already `searchUsers()`: reuse or new?").
- **Splits the work into sections** by intent (e.g. data → domain → presentation → wiring), each targeting ≤ `limits.sectionLines` (default 300; tests, tooling config and generated files excluded).
- **Output:** `plan.md`. Gate: user approves.

### 5.3 Builder (code)
- Implements **one section at a time**, strictly from `plan.md`.
- Adds **guide comments** (see §6) explaining intent and flow, left uncommitted while the user reviews.
- Writes tests linked to spec requirements (`R1`, `R2`…).
- **Stops after each section.** Loop: user asks, requests changes or approves. Next section only after explicit approval.
- After approval: removes the guide comments (`aidt clean`) and commits the clean section. One commit per section on the task branch; delivery turns them into the stack (see §7).

### 5.4 Reviewer (verify + explain)
- Fresh context: reads only spec, plan and diff. Cannot edit source (enforced by hooks where the harness supports them).
- **Cleanup check** (script): `aidt clean --check` must find no guide comments left.
- **Checks** (scripts first): section line count, coverage threshold, every requirement has a test.
- **Defect search:** reads each changed function with its callers and tests, goes through a fixed list (logic, edges, errors, security, async, performance, compatibility, test quality), reuses static analysis output, and verifies every finding before reporting it. Each finding has `file:line`, a failing scenario with real values and a `suggestion` fix. Bounded on tokens: skips what cannot break, searches instead of reading whole files, verifies only candidates.
- **Explains:** one review guide per section (§8) + `index.md`.
- **Verdict** per section: `PASS` / `FAIL`, bound to the reviewed commit SHA (a stale PASS is invalid).
- **Delivery:** prepares the stack. Publishing requires user confirmation.
- **Without a spec** (installed alone, or a change that skipped the workflow): reviews the branch against its ticket. It always asks for the ticket and anything else to consider before reviewing, since a ticket often exists even when the branch and commits do not reference it. The ticket becomes derived requirements; without one, it judges everything but coverage. No `aidt check`, no stack, no `state.json`.

### 5.4b Walkthrough (someone else's large PR)
The reviewer is fast and verdict-oriented. The walkthrough is for keeping control of a PR too big to read in one go, usually a teammate's. Separate agent, so the quick review stays quick.
- **Split by script:** `aidt walkthrough start <ref> <name>` checks the PR out (detached) in `.aidt/walkthrough/<name>/`, ignored through `.git/info/exclude`, and plans it: sections of at most `limits.sectionLines` in reading order (contracts, core, integration, UI, docs, loose tests, config). Small neighbouring layers share a section, a folder that fits is never split, each test joins its code (same name, or the folder its test folder mirrors), config joins the last section when it fits, an oversized file gets its own section, noise and formatting are listed apart.
- **One section at a time:** the agent writes guide comments in that copy (a header per file, one per changed function, findings `🔴 🟡 ❓` at the line), presents the section in chat and waits for the developer's answer before the next one.
- **Notes** in `.aidt/walkthrough/<name>.md`: progress, derived requirements, findings with their line in the PR (not in the commented copy). A later session resumes from them.
- **Close:** coverage, remaining findings written as review comments to paste, and `aidt walkthrough finish <name>`, which removes the copy and every comment in it. It never commits, pushes or comments on the PR.

### 5.4c QA (the product in use, on demand)
The reviewer reads the code against the plan. The QA **uses the product** as the people who will use it, and judges it against what they need and what the product promises them. A reviewer's PASS and green tests prove nothing to it: they cover the paths someone already thought of. Its findings are of another kind, mostly at the seams between flows that no diff shows: a group where there used to be one person, the staff side of a new state, an email that promises what the screen does not do.

- **Only when asked:** `/qa` in Claude Code, picking `qa` in Copilot. No agent hands off to it and no mode runs it on its own. On a real project one pass spent about 850 000 tokens and the whole QA of one block about 1.3 M, so it always starts with a scope and an estimate.
- **Installed alone:** `aidt add qa` copies the agent, the project template `app.md` (unless the `demo` already brought it), the report template `qa-report.md`, the walk template `qa-walk.json` and the practice `plan-check.md`.
- **Generic agent + project notes.** The agent is the same everywhere; `.aidt/app.md` is this product, shared with the `demo`: how to start and stop it and read its logs, what is faked locally, how to give each person a client of its own, the end-to-end helpers that reach a state fast, how to simulate time passing. Its «QA» part adds where the flows and promises are written, what is already known or accepted, and what someone with bad intentions could try. On the first run without it, the agent drafts it from the repository (compose files, end-to-end config and helpers, scripts) and the user approves it with the first scope.
- **Modes:** `block` (the journeys a change changes and the ones it touches), `flow` (one whole flow, every person, every state), `audit` (every flow, before a launch).
- **1. Scope and budget**, and nothing else, unless the call says the scope is approved: the journeys changed (from the plan if there is one, the changed files and `erctx context` when available), the journeys touched (older ones whose assumptions no longer hold), the promises that describe them (pages, emails, terms), and what is not built yet on purpose. It proposes the people, the states to try, about how many walks, the tier it runs on and a token estimate. Called again with "scope approved", it walks.
- **2. Walk** each journey from its real start (a link, an email, the landing page) to its real end, as each person plus someone with bad intentions. Running apps are walked with **`aidt qa walk <file>`**, the same way the demo is rendered: the agent writes the steps as JSON (`.aidt/tasks/<task-id>/qa/walks/<slug>.json`) and the CLI plays them in a real browser, with no model and no program of the agent's own (the page expressions of `keep` run inside the page). The walk is pre-approved, so what it reaches comes from the config, which the agent cannot write: `qa.origins`, by default `local` (this machine, any port). The browser goes out only through a proxy the walk starts, which refuses every other host at every hop (redirects, workers, prefetches, service workers, sockets; WebRTC limited to it) and logs what it refuses; a `request` step shows a redirect instead of following it. So a walk cannot carry what it reads out of the machine. A local port that forwards out (a development proxy, a tunnel) is a way out too: the docs say to list the app's exact origin then. Each person has a browser context of its own (cookies, storage, device: `phone` or `desktop`); a step says who does it (`as`), the first person otherwise. Steps: the demo's (`go`, `click`, `fill`, `select`, `press`, `wait`), plus `click` with `times` (a double tap: quick clicks that do not wait for the button again), `back`, `reload`, `look` (a screenshot and the page's text), `keep` (a value from the page, such as an id, reused as `{name}` in any text of a later step: another person's link or cart), `request` (a call to the app with the person's cookies: what a client that skips the page can do), `offline` (failed calls, `request` steps included) and `clear` (cookies or storage: an expired session). For every step the CLI prints what the app answered: the page's status, the calls it made with their status (another person's page named), console and page errors, and calls that failed. A step that cannot be done stops the walk with a screenshot of what the screen showed instead. The app must already be running (started as `.aidt/app.md` says); the walk never starts anything. Screenshots and logs go to `qa.output` (`.aidt/qa/`, ignored by git); the walk files are committed with the report. Walks are independent files, so several can run at once. Clickable designs and written processes are walked by reading them, the same way.
- **3. Findings:** dead end, bug, contradiction, broken promise, confusing, blind spot. Code style and structure are the reviewer's.
- **4. Confirm:** each finding reproduced a second time from a known state, by running its walk file again; what could not be is kept under "Unconfirmed", never dropped.
- **5. Verdict**, bound to the commit walked: `FAIL` with a confirmed 🔴, or with a 🟡 neither fixed nor written down as accepted by the user (unowned 🟡 are how a hundred of them pile up). Report from `qa-report.md` in `.aidt/tasks/<task-id>/qa/<mode>-<slug>.md`, each finding with the walk file that reproduces it.
- **Second pass**, in a fresh context with the first report: only what it lists as not covered, plus the fixes (their walk files run again first).
- **End-to-end tests:** the QA explores once and expensively; the suite guards cheaply from then on. Every confirmed finding that is fixed leaves a test that reproduces its steps (end to end when the project has a suite), written with the fix from the finding's walk file. The QA reuses the suite's helpers to reach a state fast, then explores.
- **Before building:** `plan-check.md`, installed with the QA, is the list a block's plan goes through (people, states, seams, contradictions, official data, business, promises, what is left out). The planner goes through it only in projects that have it: a gap found in the plan costs a line, found by the QA it costs a fix.
- **Limits:** never edits code, designs or documents, never commits, pushes or comments; its reports, walk files and the «QA» part of `.aidt/app.md` are the only files it writes. It starts and stops only what it started, and changes data only to simulate time, saying so each time. v1 walks web apps; slow calls, terminal and native mobile apps later.

### 5.4d Demo (a narrated video of what was just built, on demand)
A video that walks what a task built, screen by screen, with a voice that explains each step: for whoever reviews the PR, and for whoever asked for the change, with a ticket or without one.

- **Only when asked:** `/demo`, after the reviewer's PASS (a demo of something about to fail is wasted). No agent hands off to it.
- **Tokens for the script, none for the video.** The agent writes a script, `.aidt/tasks/<task-id>/demo/<slug>.json` (JSON, so the toolkit stays without runtime dependencies): scenes, each with where to go, what to tap or type and what the voice says (numbers and dates written as spoken). `aidt demo render <script>` turns it into the video with no model: a real browser recorded (Playwright), an offline voice (Piper by default, free), both mixed with ffmpeg, plus subtitles (`.vtt`) from the same lines.
- **Scope and cost first:** from the spec and plan if there are any, otherwise the branch and one sentence from the user on what to show. It proposes the scenes, the length and a token estimate, and writes nothing before a yes. A new format starts with its first scene alone (`--sample`), not a whole video.
- **Cost after:** render time, length and size from `aidt demo render` (in its output and the PR text), and the tokens the agent used where the tool shows them. A paid voice is optional and shows its price before it is used.
- **Changes after review:** fix the code and render again, with no tokens. When a flow or a label changed, the render stops at the step that broke and the agent fixes only those steps.
- **Where the video goes:** the script is committed; the video goes to `.aidt/demo/` (`demo.output`), which the render creates with a `.gitignore`. The command that starts the app is `demo.start` in the config, never in a script: an agent writes scripts and must not choose what a render runs. The CLI prints the PR text (what it shows, the commit it was rendered at, the length, the narration as a written walkthrough) and the user drags the video into the PR description: GitHub has no API to attach one.
- **Format:** the device's full screen, no text over the app, a circle on each tap, the main path first and then «other paths», three to four minutes at most.
- **Voice and subtitles, in the config** (`demo` in `.aidt/config.json`, §9): `voice.language` (a language and variant, e.g. `es-ES` for Spain, `es-419` for Latin America, `en-US`) and `voice.gender` (`female` or `male`), which the toolkit maps to an offline voice; `voice.model` names a specific one instead. `subtitles`: `file` (default: a `.vtt` next to the video, nothing over the app), `burned` (drawn into the video, so they show wherever it plays, a PR included) or `none`.
- **Runs the product** with `.aidt/app.md` (§5.4c); its «Demo» part adds the example person and data, the voice and the format the user approved.
- **Dependencies:** Playwright and ffmpeg from the project or the system (the CLI says what is missing); the voice model is downloaded once, with the user's yes. v1: web apps and clickable designs; terminal and native mobile later.

### 5.4e Retro (what went wrong, what it cost, lessons that stick, on demand)
A retrospective that learns from the project and feeds the workflow. Offered when a block closes (§6d), run whenever the user asks, never in the middle of a task.

- **A script counts, an agent judges.** `aidt retro` reads git (every commit's hunks and the `blame` of the lines it removed), the workflow's records (states, review guides, QA reports) and Claude Code's session records, and prints a digest, the same for the same history, with no model. The `retro` agent reads the digest, not the history.
- **Corrections by what they rewrite:** a commit that rewrites lines younger than `retro.recentDays` or already in a release is a candidate, whatever its message says (`fix` only sorts them). Each one says how old the lines were, whether a test changed, whether it corrects a correction (a chain) and whether the lines had reached a release. A commit that only adds lines is «not traceable», counted and never guessed. Git alone is enough: the records add passes, findings by severity and who caught each.
- **Cost is Claude Code's own record:** each session's recorded cost per model, split between agent steps by their tokens (weighted with a dated rate card) and reconciled to it, with the gap shown. Each agent marks its step (`aidt retro mark start|end <agent>`) in the task's `state.json`; the records say which model ran, not which agent. No record: «unknown», never an estimate shown as a measure. Only counts, models, times and branches are read, never the conversation.
- **Small samples:** every figure says its `n` and its source; under `retro.minCases` (3) it lists the cases and says «not enough data»; a recorded reviewer, QA or user finding may still justify a «single evidence» proposal. It measures the process: no author appears anywhere.
- **Bounded:** the digest has a budget (`retro.digestBudget`), heaviest candidates first and the rest counted; the agent opens at most `retro.maxDiffs` diffs.
- **Routing:** each finding goes to the earliest stage that could have avoided it (a refiner question, a plan-check item, a builder lesson for the code area, a reviewer or QA item, a setting), mechanical checks first (`products/retro/practices/retro-routing.md`). The user says yes or no to each proposal; a no is remembered with its reason (`.aidt/retro/state.json`).
- **The lessons layer** (`.aidt/lessons/<area>.md`, `general.md`): entries with id, stages, the files they apply to, evidence, date and what would show they worked. An agent loads only the entries for its stage and the code its task touches (`aidt retro lessons`), within `retro.lessonsBudget`. The next retro judges each one: «did not work» or «can be deleted». The `retro` changes an agent file (`.aidt/agents/`) only as a diff the user approves, saying that `aidt add` then keeps the file; `aidt retro lessons --check` fails when an agent no longer reads its lessons.
- **Model advice** only with measured cost and results, both ways, and checked after the change.

### 5.5 Integrations with `docs` and `context`

Optional. Detected from the project (`package.json`, `.context/`, `docs/flows/`). Without them, the same steps fall back to AI exploration.

| Step | `context` (easy-repo-context) | `docs` (living-docs) |
|---|---|---|
| `init` | Offer `erctx prompt init` + hooks | Offer `living-docs prompt init` (TS projects) |
| `refiner` | Read the `AGENTS.md` index and relevant flows instead of exploring | Read `docs/flows/` to name the business flows the change touches |
| `planner` | List the **gotchas that apply** in `plan.md` | Reuse existing flows and references |
| `builder` | Run `erctx context <file>` before editing; update docs its change makes false, in the same section | Update flow files and TSDoc in the same section |
| `reviewer` | `erctx check` gate; **affected flows and invariant warnings** from `erctx context` on changed files | `living-docs check` gate; link affected flows to the human guide |

Doc updates do not count toward section line limits. When both are present, the reviewer uses `context` for affected flows (multi-language) and `docs` for links to the human guide.

### 5.6 Modes
| Mode | Use | Steps |
|---|---|---|
| `full` | Features | All four agents |
| `light` | Small fixes | Short spec + short plan + builder + reviewer |
| `rework` | Address PR feedback | Builder + reviewer on the affected section |

**Control** is independent of the mode: the mode is the size of the task, the control is how much
the developer reviews along the way. Chosen with the refiner, stored in `state.json`, default
`workflow.control` in the config.

| Control | Developer approves | Agents do on their own |
|---|---|---|
| `strict` | spec, plan, each section (with guide comments) | nothing |
| `standard` | spec, plan | build all sections in a row, review them |
| `fast` | spec | plan, build and review; the developer reviews the finished stack |

Never skipped: section size limit, quality commands and tests, the reviewer's verdict (a FAIL is
never delivered), and an explicit yes to publish or merge. Under `standard`/`fast` agents still stop
on an ambiguous spec, a check failing twice, or anything hard to undo. Moving between agents stays
one explicit handoff per phase (a click or `/<agent>`), since both harnesses make handoffs explicit.

## 6. Guide comments

Verbose, tutorial-style comments the builder writes so the developer can follow the code while reviewing each section. Always marked so removal is deterministic:

```ts
// @guide: We check the limit BEFORE verifying the password,
// @guide: so a blocked IP never reaches the database.
if (limiter.isBlocked(ip)) return tooManyRequests(retryAfter);
```

- Prefix configurable (`guide.marker`, default `@guide`), adapted to each language's comment syntax.
- Never committed: the builder removes them with `aidt clean` when the user approves the section, so history never needs rewriting. The reviewer checks none are left.
- Removed by script. Normal comments are untouched.
- Not counted in section line limits.

## 6b. Practices and quality gates

The code the workflow produces follows written practices, checked by tools wherever a tool can do it.

- **Practices** in `.aidt/practices/`, copied into the project and editable:
  - `sustainable-code.md`: the ideas of *Código sostenible* (Carlos Blé) that pay off, split into
    always / when it pays off / not applied, plus a review checklist. The planner designs with
    it, the builder writes with it, the reviewer checks it.
  - Where code goes and how it is named comes from the `structure` product (§6c), not from a
    practice: `.aidt/structure.md` when present, otherwise the project's existing structure.
  - `static-analysis.md`: free tools that cover what SonarQube checks, per stack (cognitive
    complexity, smells, duplication, unused code, SAST, coverage, vulnerable dependencies, secrets).
- **Quality commands:** `quality.commands` in `.aidt/config.json`, or the project's single check
  script (`npm run verify`). The builder runs them before showing a section; the reviewer runs
  them as a gate, and any failure is a FAIL.
- Project rules (`AGENTS.md`) win over the practices; the practices win over the developer profile.
- This repository follows its own practices: `npm run verify` runs typecheck, Biome (with cognitive
  complexity ≤ 15), knip, jscpd and tests with a coverage minimum on `src/core`; CI adds Semgrep and
  `npm audit`, and reports findings as PR annotations.

## 6c. Structure

Many projects fail not for lack of an architecture but for lack of any organisation: junk-drawer
`utils/`, one 1,000-line `api.ts`, loose files everywhere. `structure` gives every project a
written, checked organisation, sized to what the team wants.

- **Common rules** (`structure/rules.md`, S1–S7), at every level and in every stack: no junk drawers,
  one module per resource, small files and folders, no loose files, one naming convention per kind of
  file, features that do not reach into each other, tests where the stack expects them.
- **Three levels**, chosen per project:
  1. **Conventional:** the stack's own layout and names from its official guide, nothing more.
  2. **Modular:** top level by feature, one public entry per feature, `shared` by subject.
  3. **Architecture:** bounded contexts per user flow, `domain / application / infra`, ports and
     adapters, `<what>.<role>` names, boundaries checked by a tool.
- **Presets** (`structure/presets/<stack>.md`), one per stack, each with its official sources: the
  layout and names of each level in that stack, and the tool that checks its boundaries. v0.1:
  React, Next.js, React Native, Node.js, Go, C#/.NET, Java, Kotlin (Android), Swift (iOS).
- **The decision** lives in `.aidt/structure.md` (template `templates/structure.md`): level, preset,
  layout, naming, boundaries, deliberate exceptions, migration status. It is a project rule.
- **`aidt structure audit`**: deterministic check of the rules marked (audit), thresholds in
  `structure` config (`maxFileLines` 300, `maxFolderFiles` 15, junk-drawer names), exceptions read
  from `.aidt/structure.md`. Text or `--json`; exit 1 with findings. No model involved.
- **`architect` agent:**
  - New project: asks level and preset (recommends one from the stack and the team's answers) and
    writes `.aidt/structure.md`.
  - Existing project: runs the audit, detects the structure the code is trying to follow, and proposes
    three paths: **keep it, improved** (default), the stack's **conventional** layout, or an
    **architecture**. Writes the decision, then hands the migration to the `refiner` as a normal task.
- **Migration rules:** never automatic; new code follows the target from day one; old code moves in
  reviewed sections; pure moves and renames are separate commits from logic changes.

## 6d. Session context

Every new session knows only what is in the repository, so it starts by reading. As a project grows, that reading grows with it, and nothing stops it: rules files and status documents are only ever appended to. A real project after three weeks: a 21 KB `AGENTS.md`, and a status document read first in every session that went from 22 KB to 80 KB in five days, three quarters of it the history of finished blocks. About 25 000 tokens before the first useful step, more with every block. `context` treats context like code: in layers, with limits a script checks.

| Layer | What | When it is read | Budget (default) |
|---|---|---|---|
| Always | The rules files the tool loads by itself (`AGENTS.md`, `CLAUDE.md` with its `@` imports, `.github/copilot-instructions.md`): what the project is, its commands, how to work, one-line indexes that point to the rest | automatically | 3 000 tokens |
| Start | The status (`.aidt/status.md`): where the work stands and what the next session does first | first, every session | 2 500 tokens |
| Task | The plan; the flows and invariants of the files being touched (`erctx context <file>`, §5.5) | while working | — |
| On demand | History, audits, deferred work, strategy documents | only when the task needs them, preferably through a subagent that returns conclusions instead of whole files | — |

**The status is a snapshot, not a log.** Template `templates/status.md`: *Now* (what is in progress, on which branch), *Next* (the next block: goal, first steps, a **Read first** list of paths and a **Not needed** list of what looks relevant but is not), *Open decisions* (for the user, one line each), *Recent* (the last three closed blocks, one line each, and a link to `.aidt/tasks/README.md`). It is rewritten when a block closes, never appended to. Git and the task folders are the log.

**Closing a block.** The session that closes a block knows what the next one needs, so it writes it down:
1. `.aidt/tasks/<task-id>/summary.md` (template `templates/summary.md`): what was done, the user's decisions with their date, deviations from the plan, what was left and where it is written, verdicts with their commits, the merge commit. For a workflow task, mostly links: its spec, plan and review index already are the record.
2. Its row in `.aidt/tasks/README.md`.
3. The status rewritten, with the next session's reading list.
4. `aidt context check` green, then commit.

The steps live in `.aidt/practices/session-context.md`; the project's rules file points to it in one line, and to the status as the first thing to read.

**Keeping the always layer small.**
- Indexes keep one short line per entry; the detail lives in the file the line points to.
- Rules that apply to one folder go in that folder's scoped rules (a `CLAUDE.md` in the folder for Claude Code, `.github/instructions/<name>.instructions.md` with `applyTo` for Copilot), loaded only when working there.
- No history, decision logs or plans in it.

**`aidt context check`** (no model, no network):
- Measures the *always* set (the configured files that exist, `CLAUDE.md` `@` imports followed, each file counted once) and the *start* set against `context.budget`. Tokens are estimated as characters / 4: an approximation, the same on every machine, enough to see growth and stop it.
- Over budget: exit 1, with the largest sections (by heading) of each file over budget, so it is clear what to move and where.
- The status's **Read first** list: every path must exist, since a stale pointer sends the next session the wrong way. Its total is reported, not budgeted.
- Text or `--json`. Part of the project's quality commands and CI; the builder runs it before committing a change to these files, and the reviewer reports a breach as a finding.

## 7. Delivery: stacked PRs by default

One section = one commit while building → one branch = one PR at delivery, each based on the previous one.

| Situation | Behavior |
|---|---|
| GitHub + `gh` | Chained draft PRs; linked as a native stack when `gh stack` is installed |
| GitLab + `glab` | Chained draft MRs, each targeting the previous branch |
| Other host / no CLI | Chained branches + PRs targeting the previous branch; if no API access, print the links to open them |
| `delivery.mode: single` | One PR, one commit per section, full guide in the description |

- Missing tool → one-line notice, fall back to the next option. Never block.
- PRs are created as **drafts**. Publishing and merging always require user confirmation.
- Changing an approved section → builder restacks the branches above it.
- Each PR description = its section guide + link to `index.md`.

Two steps, so nothing leaves the machine without a yes:

1. `aidt stack prepare [--base <trunk>]`: refuses unless every section is `PASS` with a commit, a
   review guide, and the commits sit in order on the task branch. Then creates one local branch per
   section at its commit (`<task-branch>-s01-<name>`, each based on the previous one), records them
   in `state.json` (`phase: deliver`) and prints the plan. Never moves a branch that already exists
   at another commit. Pushes nothing.
2. `aidt stack submit [--dry-run]`: re-runs the same checks, requires the prepared branches,
   pushes them (`--force-with-lease`) and opens one draft PR per section with the adapter above,
   reusing PRs already open. Records each PR, `delivery.tool` and `phase: done` in `state.json`.
   `--dry-run` prints the commands and changes nothing.

## 8. Artifacts

### spec.md
```markdown
# <Ticket> · <title>
Branch: `<branch>` · Source: <ticket link or "prompt"> · Mode: full

## Goal
## Context (current behavior)
## Requirements          R1, R2… (testable)
## Acceptance criteria   Given / When / Then with real data
## Edge cases
## Out of scope
## Decisions             what the user decided during refining
```

### plan.md
```markdown
# Plan · <title>
## Approach              chosen option + rejected alternatives (one line each)
## Structure             where things go, naming
## Reuse                 existing code reused or deliberately not reused
## Sections
| # | Name | Intent | Files | Est. lines | Covers |
| S1 | Data access | … | … | ~180 | R1, R2 |
## Tests                 requirement → test mapping
## Assumptions
## Risks
```

### review/sNN-<slug>.md (per section / PR)
Sections (each enabled/disabled or extended via `templates/review-section.md`):
- At a glance (lines, files, noise filtered)
- Predict first
- What it does
- Walkthrough with real data
- Read carefully / skim
- Affected flows (direct and indirect, from changed symbols)
- Ticket coverage for the requirements in this section
- Findings (verified defects with a failing scenario and a suggested fix; misaligned with spec, not requested)
- Questions for the author

### state.json
```json
{
  "branch": "feat/AUTH-87-login-rate-limit",
  "mode": "full",
  "phase": "build",
  "sections": [
    { "id": "S1", "status": "approved", "branch": "feat/AUTH-87/s01-data", "commit": "a1b2c3d", "verdict": "PASS" },
    { "id": "S2", "status": "in-progress" }
  ]
}
```

## 9. Configuration

`.aidt/config.json` (project) merged over `~/.aidt/config.json` (personal) over defaults.

```json
{
  "$schema": "https://…/aidt.schema.json",
  "sync": { "agents": ".aidt/agents", "harnesses": ["copilot", "claude-code"] },
  "limits": { "sectionLines": 300, "exclude": ["**/*.lock", "**/*.snap", "**/generated/**"] },
  "tests": { "coverage": 80, "requireRequirementTests": true },
  "configFiles": { "patterns": ["**/package.json", "**/tsconfig*.json", ".github/**"] },
  "guide": { "marker": "@guide" },
  "delivery": { "mode": "stack", "draft": true },
  "workflow": { "control": "strict" },
  "models": {
    "refiner": "balanced",
    "planner": "balanced",
    "builder": "balanced",
    "reviewer": "balanced"
  },
  "artifacts": { "path": ".aidt/tasks", "commit": true },
  "context": {
    "always": ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"],
    "start": [".aidt/status.md"],
    "budget": { "always": 3000, "start": 2500 }
  },
  "demo": {
    "output": ".aidt/demo",
    "voice": { "language": "es-419", "gender": "female" },
    "subtitles": "file"
  },
  "qa": { "output": ".aidt/qa", "origins": ["local"] },
  "retro": { "recentDays": 14, "minCases": 3, "digestBudget": 8000, "maxDiffs": 15, "lessonsBudget": 1500 }
}
```

Model tiers (`efficient` / `balanced` / `max`) map to concrete models per harness in the adapter, so configs stay portable.

## 10. Agnostic by design

- **Canonical agents** in `.aidt/agents/*.md`: frontmatter (name, description, tier, context, capabilities with scoped writes and commands, handoff) + instructions. Format: `products/workflow/agents/README.md`.
- **Adapters** render them per harness with `aidt sync` (`aidt sync --check` fails in CI when the generated files are out of date):
  - **GitHub Copilot:** one custom agent per agent in `.github/agents/<name>.agent.md`, tools mapped from capabilities and a handoff button to the next agent. Copilot cannot scope writes or commands, so the limits travel as explicit instructions.
  - **Claude Code:** one skill per agent in `.claude/skills/<name>/SKILL.md`, invoked as `/<name>`, model from the tier (efficient → haiku, balanced → sonnet, max → opus, changed with `models` in `.aidt/config.json`, which can also move an agent to another tier and give Copilot a model per tier), scoped writes and commands pre-approved (`Edit(<glob>)`, `Bash(<command> *)`) so anything else asks the user. Agents with `context: fresh` (the reviewer) run in a forked subagent that never saw the conversation.
  - Later: Codex, Gemini CLI, Cursor…
  - Chat-only tools (ChatGPT web, self-hosted UIs): exported as copy-paste prompts.
- Shared standards used where they exist: `AGENTS.md`, Agent Skills.
- Hard guarantees (reviewer cannot edit, line limit, PASS bound to SHA) use hooks where supported; elsewhere they run as scripts in the reviewer step.

## 11. CLI (`aidt`)

TypeScript, Node 24, minimal dependencies.

| Command | What |
|---|---|
| `aidt add <product\|agent>` | Copy a product's files into the repo, or one standalone agent (`refiner`, `reviewer`, `walkthrough`) with only the templates and practices it reads |
| `aidt sync` | Render canonical agents to each configured harness |
| `aidt diff [--section S1]` | Diff stats with noise filtered |
| `aidt clean` | Remove guide comments |
| `aidt check` | Task gates: every section within the line limit, every spec requirement referenced by a test of the task. Coverage stays in the quality commands |
| `aidt stack <prepare\|submit>` | Build / publish the stack via the detected delivery adapter |
| `aidt structure audit` | Check the common structure rules; exceptions from `.aidt/structure.md` |
| `aidt walkthrough <plan\|start\|finish>` | Split a change into ordered sections; check a PR out in an ignored worktree and remove it (§5.4b) |
| `aidt context check [--json]` | What every session loads, against `context.budget`; the status's reading list exists (§6d) |
| `aidt demo render <script>` | Record a demo script as a narrated video with subtitles, no model (§5.4d) |
| `aidt qa walk <file>` | Play a QA walk in a real browser, one context per person, and print what the app answered at each step, no model (§5.4c) |
| `aidt customize <agent>` | Optional guided customization |

Agents call these scripts instead of doing mechanical work with tokens. Adapters also allow each `aidt` command as `npx @akiles94/ai-dev-toolkit …`, so agents work without a global install.

## 12. Distribution and security

- Public repo, MIT. Every product can be copied by hand (for locked-down environments).
- npm package `aidt` (or `npx`): no install scripts, no network calls, no telemetry, minimal pinned dependencies, signed provenance.
- VS Code extension: later and optional. Nothing depends on it.
- Integrated packages: `living-docs` has no runtime dependencies; `easy-repo-context` has one (`yaml`). Both are optional; neither calls a model or the network.

## 13. Roadmap

- **v0:** `workflow` (four agents, templates, `clean`, `check`, `diff`, `stack`), `structure` (rules, levels, nine presets, `audit`, `architect`), adapters for Copilot and Claude Code.
- **v1:** `context` (§6d: layers, `aidt context check`, status and closing, easy-repo-context integration), the `demo` agent (§5.4d), the `qa` agent (§5.4c), `review` (external PRs), `init`, `profile`, the `docs` integration, more adapters, measured token benchmarks.
- **v2:** VS Code extension (panel, per-section diff, progress) on the same core.

## 14. Open questions

1. Canonical agent format: custom frontmatter, or reuse an existing one (e.g. Claude subagent format) as the base?
2. Monorepo layout for the CLI: single package for v0, split later?
3. Token estimate for `aidt context check`: characters / 4 is an approximation; a real tokenizer would add a dependency per model. Revisit if the estimate misleads.
