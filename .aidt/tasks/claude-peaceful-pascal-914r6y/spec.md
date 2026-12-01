# retro-evidence · When the retro may propose, and where a stage-wide rule goes

> Branch: `claude/peaceful-pascal-914r6y` · Source: the maintainer's request of 01/12/2026, after the
> two real runs of the retro (examples repository, `examples/retro/`) · Mode: light · Status: draft
> (4 open questions)

## Goal

The retro proposes changes to the workflow when the evidence is real and small, and those changes
reach the stage that should apply them, without the project giving up the toolkit's updates to its
agents.

## Context

- **The `retro` spec as approved** (`.aidt/tasks/claude-admiring-gates-ttg92l/spec.md`): R13 sets
  «not enough data» under `retro.minCases` (default 5); R18 says the retro never edits the toolkit's
  agent files, and lessons live in `.aidt/lessons/` by agent and code area.
- **The two real runs** (examples repository) left two doubts: no real run had checked that an
  agent runs `aidt retro lessons` and follows what it prints; and most groups of mistakes fell under
  5 cases, while most proposals came out as project tests rather than workflow changes.
- **What they show on closer reading.** In the ai-dev-toolkit run, 4 of 5 proposals were tests
  because R17 asks for a mechanical check first, not because of R18: the one finding routed to the
  planner became a test plus a plan-check item. In the examples run, 2 of 4 proposals were refiner
  lessons in `general.md`, made on 1 and 2 cases and marked «not enough data». So the minimum
  already did not stop proposals. It only stopped the word «trend».
- **The measured run** ([evidence.md](evidence.md), 7 runs of the builder on a small project):
  - The builder ran `aidt retro lessons build …` in 7 of 7 runs, before opening code.
  - It followed an area lesson in 3 of 3 runs and a general lesson in 2 of 2. No run without the
    lesson did the same.
  - Reading a lesson cost 120–175 tokens, inside the spread between runs ($0.13–$0.16 per run).
  - Two things went wrong. A general lesson at the build stage («test every number with `NaN`,
    `Infinity`, a negative») made the builder invent an error code the spec never had, in 2 of 2
    runs. And 2 of 8 runs passed `src` as the files touched, which loaded a lesson about unrelated
    code.
- **A change already on the branch.** Commit `408d109` already changes this behaviour:
  - `retro.minCases` goes to 3, and a recorded finding allows a «single evidence» proposal.
  - The retro may change `.aidt/agents/*.md` by a diff the user approves.
  - `aidt retro lessons --check` fails an agent that no longer calls its lessons.

  It came with no change to the spec and no section in the task's state, so it has not been
  approved. This spec decides what stays (open question 4).

## Requirements

Written with the recommended option of each open question. They change with the answers.

- **R1** Under `retro.minCases` cases (default **5**, as approved) a figure lists its cases and says
  «not enough data», never a trend. *(Q2)*
- **R2** A group of mistakes under `retro.minCases` may still get a proposal only when a reviewer,
  the QA or the user recorded the finding (a review finding, a QA report, a task). The proposal is
  marked «single evidence», prefers a mechanical check, and says what would show it was wrong.
  Commits alone under the minimum get their cases listed and no proposal. *(Q2)*
- **R3** The retro never edits an agent's file. A rule that should hold for every task at a stage
  is proposed as a lesson in `general.md` tagged with that stage, and the report says that the stage
  reads it on every task. *(Q1)*
- **R4** A lesson that makes a stage decide behaviour the spec did not define (an input to refuse,
  an error, a message) goes to the refiner, as a question it asks. A lesson for the builder or the
  reviewer only says how to do or check what the spec already defines.
- **R5** `aidt retro lessons --check` fails when an installed agent no longer runs
  `aidt retro lessons <its stage>`, because its lessons would never be read. (As in `408d109`.)
- **R6** When a path given to `aidt retro lessons` covers more than one area (`src`, `.`), it still
  loads what it loads, and it names each lesson loaded only because of that broad path. It also
  asks for the files the task touches. Each agent's instruction says to pass the files its task
  lists, not folders above them. *(Q3)*
- **R7** The documentation says it as it does the rest:
  - `docs/retro.md`: when a proposal is possible under the minimum, where a stage-wide rule goes,
    and the measured run of a lesson with its cost.
  - `docs/design.md`, `docs/cli.md` and the CHANGELOG.
  - The measured run kept in the examples repository next to the other two.
- **R8** `npm run verify` stays green, with a test for each requirement above.

## Acceptance criteria

| Req | Given | When | Then |
|---|---|---|---|
| R1 | 3 corrections of one kind, no recorded finding, default settings | `aidt retro` | «3 cases: not enough data for a trend» and the 3 commits listed |
| R2 | The QA recorded QA-02 (a 500 on a `null` body), one commit fixed it | The retro agent writes its report | One proposal marked «single evidence», a test first, with «worked if» and what would show it wrong |
| R2 | 2 commits that rewrote the same lines, no task, review or QA record | The retro agent writes its report | The 2 commits listed under «not enough data», no proposal |
| R3 | A finding «the spec never said when a message disappears» | The retro proposes and the user says yes | An entry in `.aidt/lessons/general.md` with `Stages: refine`; no file under `.aidt/agents/` changes |
| R4 | A finding «a `NaN` net total reached the receipt» on a project with an approved discount spec | The retro routes it | A refiner question («what does each number answer for `NaN`, `Infinity`, a negative?») and a test; no builder lesson that asks the builder to pick the answer |
| R5 | `.aidt/agents/builder.md` edited by hand, without its `aidt retro lessons build` line | `aidt retro lessons --check` | Exit 1, naming `builder.md` |
| R6 | Lessons for `src/prices/` and `src/orders/` | `aidt retro lessons build src tests` | Both lessons, then a line naming L-orders-1 as loaded only because of `src`, asking for the files the task touches |
| R6 | The same lessons | `aidt retro lessons build src/prices/discount.ts` | Only the `src/prices/` lesson, no such line |
| R7 | The docs after the change | Reading `docs/retro.md` | The run's table (lesson read 7 of 7, followed 5 of 5, 120–175 tokens, $0.13–$0.16 per run) and a link to it in the examples repository |

## Out of scope

- Changing R17: a mechanical check still comes before text.
- Changing how a lesson is judged at the next retro (R20), its budget (R19) or the retro's own cost
  (R30).
- Measuring the refiner, the planner, the reviewer and the QA the same way: worth doing, as a task of
  its own.
- Any change to the toolkit's own agent files made by a project's retro.

## Decisions

- **The evidence first, the rule second** (the maintainer, 01/12/2026): measure whether an agent
  reads and follows a lesson before deciding to change R13 or R18. Done: [evidence.md](evidence.md).
- **No change to the retro's code before this spec is approved** (the maintainer, 01/12/2026).

## Open questions

1. **R18: where does a rule for every task of a stage go?**
   - **A (recommended).** Keep R18: the retro never edits an agent's file, and a stage-wide rule
     is a `general.md` lesson tagged with its stage (R3). The run shows that this channel works:
     general lesson read and followed 2 of 2, for about 120 tokens. The project keeps the toolkit's
     updates. The agent-file diffs of `408d109` are removed.
   - **B.** Keep `408d109`: the retro proposes a diff of `.aidt/agents/<agent>.md` and applies it on
     a yes. The item sits at the exact step of the agent's file. But that file stops receiving the
     toolkit's changes, and nothing measured shows a lesson falls short.
   - **C.** A first, B only as a way out: when the next retro finds that a stage-wide lesson «did not
     work», it may propose the diff, with its cost.
2. **R13: the minimum, and proposals under it.**
   - **A (recommended).** The minimum stays at 5 for trends (R1), and a recorded finding allows a
     «single evidence» proposal (R2). The real runs already made proposals under the minimum.
     What was missing was a rule saying when that is allowed, not a lower number. With 3 cases,
     «trend» would mean even less.
   - **B.** As `408d109`: the minimum goes to 3, plus «single evidence».
   - **C.** Back to the approved text: 5, and no rule for proposals under it.
3. **R6: an agent that passes a broad folder.**
   - **A (recommended).** `aidt retro lessons` names the lessons loaded only because of a broad
     path and asks for the files, and the agents are told to pass the files their task lists. It
     works for every stage and keeps the load to the task's code.
   - **B.** Without files, `aidt retro lessons` takes them from the task's plan. It is more
     mechanical, but only the builder and the reviewer have a plan.
   - **C.** Leave it: the 1,500-token budget already caps the load.
4. **Commit `408d109`, already on the branch without approval.**
   - **A (recommended).** Leave it as it is until this spec is approved. Then the first section of
     the plan brings the code in line with the answers above, including removing what is not
     approved.
   - **B.** Revert it now, before planning, and build what is approved from the code as it was at
     S13.
