# Plan · When the retro may propose, and where a stage-wide rule goes

> Spec: [spec.md](spec.md) · Branch: `claude/peaceful-pascal-914r6y` · Status: approved (01/12/2026)

## Approach

Three sections, in this order:

- **S1** brings the code and text of `408d109` in line with the spec. The minimum goes back to 5,
  and «single evidence» and the agents check stay. Agent-file diffs go out, and stage-wide rules
  become `general.md` lessons. Behaviour the spec never defined goes to the refiner.
- **S2** makes `aidt retro lessons` name the lessons that a broad path loaded, read `.` as the
  whole project, and tell the five agents to pass their task's files.
- **S3** publishes the measured run in the examples repository and in `docs/retro.md`. Before
  that, it repeats the run with a broad path to see what the agent does with the new line.

**Discarded:**
- Reverting `408d109` and starting again from S13: half of it stays (R2, R5), so reverting would
  then rewrite the same lines.
- One section for everything: S2 is the only code change with logic, and it reads better alone.

## Structure

| Path | Responsibility | New / changed |
|---|---|---|
| `src/shared/config/config.ts` | `retro.minCases` default back to 5 | Changed (S1) |
| `products/retro/agents/retro.md` | No `.aidt/agents/*.md` in `writes`; stage-wide rule → `general.md` lesson; spec gaps → refiner; no «yes to an agent-file change» | Changed (S1) |
| `products/retro/practices/retro-routing.md` | «Agent files: by diff» replaced by «Rules for every task of a stage» and «What the spec never defined» | Changed (S1) |
| `products/retro/templates/retro-report.md` | No `**Diff:**` line and no «agent-file diff» kind | Changed (S1) |
| `src/retro/retro-lessons.ts` | `select` also returns the lessons loaded only through a broad path; a path is normalised (`./x` → `x`, `.` → the whole project) | Changed (S2) |
| `src/retro/retro.command.ts` | `aidt retro lessons` prints the line that names them and asks for the files | Changed (S2) |
| `products/workflow/agents/{refiner,planner,builder,reviewer}.md`, `products/qa/agents/qa.md` | «the files your task lists, not a folder above them» | Changed (S2) |
| `docs/retro.md`, `docs/design.md`, `docs/cli.md`, `CHANGELOG.md` | Each section documents what it changes | Changed (S1–S3) |
| `ai-dev-toolkit-examples`: `examples/retro/lesson-run.md`, `examples/retro/README.md` | The measured run, its setup, its lessons and its table; a row next to the two retro runs | New / changed (S3) |

## Reuse

- `checkAgents` and its test (`408d109`) stay as they are: they already are R5.
- The «single evidence» text in the agent, the practice and the template (`408d109`) stays. Only
  «a PR comment» goes out of the list of recorded findings, because the retro does not read PR
  comments (out of scope of the `retro` spec).
- `related()` in `retro-lessons.ts` already decides what a path matches. S2 adds the question
  «which side is the ancestor» and keeps the matching as it is.
- `evidence.md` of this task is the source of S3's page and of the setup to repeat the run.

## Decisions

- **Every lesson a broad path loads is named, and `.` is the whole project** (the maintainer,
  01/12/2026). The spec's R6 was reworded at the plan: `aidt` cannot tell which of the lessons a
  broad path loads the task needs.
- **The run goes to the examples repository** (the maintainer, 01/12/2026). This session got push
  access to it and the examples repository's `AGENTS.md` asks to keep every run in full.
- **Test names carry this task's id** (`retro-evidence R2: …`): the `retro` spec already uses
  R1–R30 in the same test files, and `aidt check` matches the bare id.
- **A path is «broad» for a lesson when the path is a strict ancestor of the lesson's area and no
  other path given is inside that area.** A lesson matched by `src/prices/discount.ts` is never
  named, even when `src` is also given.

## Sections

| # | Name | Intent | Main files | Est. lines | Covers |
|---|---|---|---|---|---|
| S1 | Back to the spec | The minimum, single evidence, no agent-file diffs, spec gaps to the refiner | `retro.md`, `retro-routing.md`, `config.ts`, docs | ~110 | R1–R5, R8 |
| S2 | Broad paths | Name what a broad path loaded; `.` is the project; agents pass their files | `retro-lessons.ts`, `retro.command.ts`, 5 agents, docs | ~90 | R6, R8 |
| S3 | The measured run | Repeat it with a broad path, then publish it here and in the examples repository | `docs/retro.md`, examples repository | ~70 | R7, R8 |

### S1 · Back to the spec

- **Goal:**
  - Config: `retro.minCases` back to 5. The «not enough data» figures follow from it with no code
    change, because `retro-digest.ts` and `retro-advice.ts` already read the setting.
  - Agent: `.aidt/agents/*.md` leaves its `writes`. Step 4 says that a change to how a stage works
    is a `general.md` lesson tagged with that stage, and that the report says the stage reads it on
    every task. Behaviour the spec never defined becomes a refiner question, not a builder lesson.
    The «yes to an agent-file change» bullet goes.
  - Practice: «Agent files: by diff» is replaced by those two rules, and the «single evidence»
    list is aligned with R2.
  - Template: the `**Diff:**` line goes, and the kind becomes `lesson (general, every task of the
    stage)`.
  - Docs:
    - `docs/retro.md`: «Changing an agent file» becomes «Rules for every task of a stage», and
      «Few cases» says 5. The paragraph about judging lessons goes back under «The lessons layer»:
      `408d109` left it under «Few cases».
    - `docs/design.md` and `docs/cli.md`: 5, and no agent-file diffs.
    - CHANGELOG: under *Unreleased*, the `408d109` line rewritten to what stays.
- **Depends on:** —
- **Done when:**
  - `npm run verify` passes.
  - The R18 test is back to «the agent writes no agent file of the toolkit», and the new tests
    below pass.
  - No text in `products/`, `docs/` or `src/` mentions an agent-file diff or a minimum of 3.

### S2 · Broad paths

- **Goal:**
  - `select` normalises each path: a leading `./` is dropped, and `.`, `./` or an empty path
    stand for the whole project.
  - It returns `broad`: each loaded area lesson whose every matching path is a strict ancestor of
    its area, with that path.
  - `aidt retro lessons` prints the lessons as today, then one line like
    «Loaded only because of a broad path: L-orders-1, L-prices-1 (`src`). Run it again with the
    files your task touches.»
  - The five agents' paragraph says: «the files your task lists (the plan's Structure when there
    is one), not a folder above them». The `docs/retro.md` lessons paragraph says the same.
- **Depends on:** S1, for the docs that both change.
- **Done when:** the R6 tests below pass and the agents' tests check the new wording.

### S3 · The measured run

- **Goal:**
  1. Rebuild the `till` project of `evidence.md` (the same files, spec, plan and lessons) with the
     toolkit of S2. Run `/builder` 3 times with `prices.md` and `orders.md`.
  2. Record whether the agent passes a broad path, sees the new line, and calls again with the
     files. Together with the 7 earlier runs, this measures what R6 changed. Expected cost: about
     $0.45.
  3. Write `examples/retro/lesson-run.md` in the examples repository: setup, lessons verbatim,
     both tables, how it was measured, and its limits. Add a row to `examples/retro/README.md`,
     and push to a branch of the same name there.
  4. Add «## A lesson in a real run» to `docs/retro.md`: read 7 of 7, followed 5 of 5, 120–175
     tokens, $0.13–$0.16 per run, the error code that a build-stage lesson invented, and the link.
  5. Note it in the CHANGELOG.
- **Depends on:** S2.
- **Done when:** the R7 test passes, and the examples branch is pushed with the page and the row.

## Tests

| Req | Test (file › name) | Level | Section |
|---|---|---|---|
| R1 | `src/retro/retro-digest.test.ts` › retro-evidence R1: 3 cases under the default minimum say «not enough data» | unit | S1 |
| R2 | `products/retro/retro.test.ts` › retro-evidence R2: under the minimum a proposal needs a recorded finding and is marked single evidence | unit (text) | S1 |
| R3 | `products/retro/retro.test.ts` › retro-evidence R3: a stage-wide rule is a general lesson; the retro writes no agent file | unit (text) | S1 |
| R4 | `products/retro/retro.test.ts` › retro-evidence R4: behaviour the spec never defined is a refiner question | unit (text) | S1 |
| R5 | `src/retro/retro-lessons.test.ts` › retro-evidence R5: --check fails an installed agent that no longer reads its lessons (the `408d109` test, renamed) | unit | S1 |
| R6 | `src/retro/retro-lessons.test.ts` › retro-evidence R6: a broad path names every lesson it loaded; a file inside the area names none; `.` is the whole project | unit | S2 |
| R6 | `products/workflow/agents.test.ts`, `products/qa/qa.test.ts` › retro-evidence R6: each agent passes its task's files, not a folder above them | unit (text) | S2 |
| R7 | `products/retro/retro.test.ts` › retro-evidence R7: the page shows the lesson run with its cost and links it | unit (text) | S3 |
| R8 | `npm run verify` in each section | all | S1–S3 |

## Assumptions

- `retro-digest.ts` and `retro-advice.ts` take `minCases` only from the config, so changing the
  default is enough for R1: `grep minCases src` shows no other value.
- The 7 runs measured on `408d109` still hold after S1 and S2 for «read and followed». Neither
  section changes what a narrow path loads.

## Risks

- **The link in `docs/retro.md` points to the examples repository's `main`**, like the other two
  runs. The page exists there only once its branch is merged. Merge the examples branch first, or
  the link is dead for a while.
- **S3 needs a machine where `claude` runs headless.** This session has one. A repeat by someone
  else costs about $0.15 a run.
- **The «single evidence» path is not measured:** no real retro has used it yet. The next retro
  with a QA report will be the first evidence.
