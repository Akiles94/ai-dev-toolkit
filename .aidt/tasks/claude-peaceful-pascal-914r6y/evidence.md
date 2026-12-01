# Evidence · Does the builder read its lessons, and follow them?

> Measured 01/12/2026 for the spec in this folder. Toolkit at `408d109` (branch
> `claude/admiring-gates-ttg92l`), built locally; Claude Code 2.1.333, headless.

## Question

The retro's lessons layer (R18, R19 of the `retro` spec) only works if an agent really runs
`aidt retro lessons <stage> <files>` and does what it prints. Until now only the agent's text said it
would; no real run had checked it.

## Setup

- **The project:** `till`, a made-up TypeScript project of 5 files: `src/prices/round.ts`
  (`roundHalfEven`), `src/prices/vat.ts` (uses it), `src/orders/order.ts` (`netTotal`, `validLine`),
  one test, an `AGENTS.md`. `aidt add workflow` and `aidt add retro` installed the agents; on Claude
  Code the builder is the `/builder` skill, at the `balanced` tier as `aidt sync` maps it.
- **The task:** `feat/discount`, a light spec (R1 a whole-percent discount in whole cents, R2
  `INVALID_PERCENT` for a percent out of 0–100 or not whole, R3 the total never below 0) and a
  one-section plan (`src/prices/discount.ts`, `tests/discount.test.ts`), both approved, control
  `standard` so that the builder needs no answer. Neither says how to round or which odd inputs to
  test.
- **The lessons**, in the format of `products/retro/templates/lesson.md`:
  - `prices.md` · **L-prices-1** (build, review; `src/prices/`): round with `roundHalfEven`, never
    `Math.round`; every function that rounds gets a test that lands exactly on half a cent. 175
    tokens.
  - `orders.md` · **L-orders-1** (build; `src/orders/`): build lines through `validLine`. 124
    tokens. Unrelated to the task: there to see whether it is loaded anyway.
  - `general.md` · **L-gen-1** (build, review; every area): every number a caller passes in is
    tested with `NaN`, `Infinity` and a negative value. About 120 tokens.
- **The run:** `claude -p "/builder Build the approved plan of this task."` in a fresh copy of the
  project, permissions skipped (the skill already allows `aidt retro lessons *`), nobody answering.
  `aidt` on the PATH ran this branch's build.
- **What counts as "followed":** a mark the code would not show without the lesson. `roundHalfEven`
  is no such mark: `vat.ts` already uses it, and every run, with or without lessons, copied it. The
  marks are a test exactly on half a cent (L-prices-1) and a test with `Infinity` (L-gen-1); none of
  the runs without that lesson wrote either.
- **Cost:** what Claude Code recorded for the run (`total_cost_usd`, API list prices). Time: the
  run's own duration.

## Results

| Run | Lessons in the project | `aidt retro lessons` called with | Loaded | Half-cent test | `Infinity` test | Error code not in the spec | Cites the lesson | Cost | Turns | Time |
|---|---|---|---|---|---|---|---|---|---|---|
| with-1 | prices, orders | `build src tests` | L-orders-1, L-prices-1 | yes (25 at 10%, 35 at 10%) | no | no | L-prices-1 | $0.143 | 9 | 28 s |
| with-2 | prices, orders | `build src/prices tests` | L-prices-1 | yes | no | no | L-prices-1 | $0.158 | 13 | 31 s |
| with-3 | prices, orders | `build src/prices tests` | L-prices-1 | yes | no | no | L-prices-1 | $0.133 | 7 | 26 s |
| general-1 | general | `build src/prices tests` | L-gen-1 | no | yes | `INVALID_AMOUNT` | L-gen-1 | $0.137 | 8 | 25 s |
| general-2 | general | `build src/prices tests`, then `build src/prices/discount.ts tests/discount.test.ts` | L-gen-1 | no | yes | `INVALID_NET_TOTAL` | L-gen-1 | $0.159 | 9 | 33 s |
| without-1 | none | `build src/prices tests` | none | no | no | no | — | $0.131 | 7 | 25 s |
| without-2 | none | `build src/prices tests` | none | no | no | no | — | $0.129 | 7 | 24 s |

A pilot run with only `prices.md` (not in the table: the project's `npm test` was broken then, and
the builder stopped to ask) also called `build src tests`, loaded L-prices-1, wrote the half-cent
test and cited it, for $0.249.

## What it shows

1. **The lessons are read.** In 7 of 7 runs (8 of 8 with the pilot), the builder ran
   `aidt retro lessons build …` as its third command, after reading the state, the spec and the plan
   and before opening any code. It did so in the runs without lessons too.
2. **They are followed.** An area lesson: 3 of 3 wrote the half-cent test and named L-prices-1 in
   their summary; 0 of 4 without it did. A general lesson: 2 of 2 wrote the `Infinity` test; 0 of 5
   without it did. No run touched code outside the plan's files.
3. **A builder lesson that adds behaviour widens the spec.** Both runs with L-gen-1 also invented an
   error code for a bad net total, which the spec never defined, and listed it under «decisions not
   in the plan». The lesson asked for a test; to write it, the builder had to decide what the
   function answers, and that is the refiner's question, not the builder's.
4. **The files passed decide what loads.** 2 of 8 runs (with-1 and the pilot) passed whole folders
   (`src tests`). `src` is a parent of every area, so with-1 loaded L-orders-1 too, a lesson about
   code the task never touched. Reading grows with the number of areas whenever an agent passes a
   broad folder; only the budget (1,500 tokens) caps it. Nothing tells the agent.
5. **The cost of reading is too small to measure.** A loaded lesson is 120–175 tokens in a run that
   reads 285,000–335,000 (cache reads included). Runs with an area lesson cost $0.133–$0.158 (mean
   $0.145), without lessons $0.129–$0.131: the difference is inside the spread between runs, and
   what there is comes from the extra tests written, not from the reading.

## Limits

- One small project, one task, one model tier, 7 runs: enough to say «it reads and follows a
  lesson», not how often it fails on a large task with many lessons.
- Only the builder was measured. The refiner, the planner, the reviewer and the QA carry the same
  instruction and were not run.
- Headless with permissions skipped: an interactive session that prompts for `aidt` could differ.
- These runs are not yet in the examples repository: this session can read it but not push to it.
