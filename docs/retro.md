# Retro: what went wrong, what it cost, lessons that stick

A retrospective that learns from the project and feeds the workflow. You ask for one when a block
closes (or whenever you like) and get: which changes corrected earlier work and where each mistake
was caught, what the AI work cost per block, agent and model, and concrete changes to the rules the
agents read, each one approved by you, so the same mistake is not made twice.

```bash
npx @akiles94/ai-dev-toolkit add retro
npx @akiles94/ai-dev-toolkit retro          # the digest, from git alone, no tokens
```

Then `/retro` in Claude Code, or pick `retro` in Copilot.

## Why a retro

On a real project a mistake becomes a rule only when someone notices: a gotchas file grows by hand,
one entry at a time, and the same lesson reaches the reviewer's checklist, the QA's brief and the
plan check one by one. Nothing reads across blocks to find what repeats, and nothing says whether a
lesson worked. Commit messages do not help: a project's subjects cannot be relied on to say which
commits are fixes.

## What it does, step by step

1. **`aidt retro` counts, with no model.** It reads every commit's hunks and the `blame` of the
   lines each one removed, the tags, and whether the clone is shallow. A commit that rewrites lines
   younger than `retro.recentDays` (14) or already in a release is a **correction candidate**,
   whatever its message says. For each: how old the lines were, whether a test changed, whether it
   corrects a correction (a **chain**), whether the lines had reached a release. A commit that only
   adds lines is «not traceable»: counted, never guessed. Merges, documentation, lockfiles and
   generated files are left out.
2. **It adds what the workflow recorded**, when it exists: review passes per section, findings by
   severity and who caught each (the reviewer, the QA, or after the merge), QA passes, and which
   corrections hit code a rules or lessons file already named («a lesson existed»). A record that
   does not exist says «not available», never 0.
3. **It adds cost and model** from Claude Code's session records on your machine (next section).
4. **It writes the digest** (`--json` for the agent): every figure with its number of cases and its
   source, «not enough data» under `retro.minCases` (5), the candidates heaviest first within
   `retro.digestBudget` (8,000 tokens) and the rest only counted. No author name or email appears.
5. **The `retro` agent judges.** It opens at most `retro.maxDiffs` (15) candidate diffs, decides
   which are real mistakes, groups the ones that repeat, and sends each to the **earliest stage**
   that could have avoided it: a question the refiner always asks, an item of the plan check, a
   lesson for the builder about that code, an item of the reviewer's checklist or the QA's brief, or
   a setting. A test or a lint rule first; text only when no check can say it, and it says why.
6. **You say yes or no to each proposal.** A lesson goes to the lessons layer; a check goes to the
   builder as a task; a tier goes to `models.agents`. A no is saved with its reason
   (`aidt retro reject`) and not proposed again without new evidence.
7. **`aidt retro close`** remembers where this retro stopped: the next one examines only what is
   new, and says «Nothing new since the retro of …» when nothing is.

A partial clone says how many days of history are missing and offers `aidt retro --unshallow`;
without your yes nothing is fetched and every total says «since» its first day.

## The lessons layer

Lessons live in `.aidt/lessons/`, one file per code area plus `general.md`, never inside the
agents' files (`aidt add` never overwrites those, so editing them would split your project from the
toolkit's updates). Each entry has an id, the stages that read it, the files it applies to, its
evidence, its date and what would show it worked ([format](../products/retro/templates/lesson.md)).

Each agent runs `aidt retro lessons <stage> <files…>` before touching code and loads only the
entries for its stage and that code, plus the general ones, within `retro.lessonsBudget` (1,500
tokens): reading does not grow with the number of lessons. `aidt retro lessons --check` refuses an
incomplete entry and a load over the budget.

The next retro judges each lesson: «did not work» when its mistake came back on its code (then make
it mechanical or move it earlier), «can be deleted» when it stayed quiet for `retro.quietBlocks` (3)
retros and a check covers it. A lesson that would help any project becomes the draft of an issue
for the toolkit (`aidt retro draft`), refused while it names a path, code, the project or a person,
and never sent.

## Cost and model

Each agent marks its step: `aidt retro mark start <agent>` first and `mark end <agent>` last write
`{agent, startedAt, endedAt}` into the task's `state.json`. Claude Code's records say which model ran
each message and its tokens (fresh, cache read, cache write, output), but not which agent: the marks
do.

- **The cost is Claude Code's own record** for the session, per model (what `/cost` shows). It is
  split between the agents' steps by each message's tokens weighted with a dated rate card, and the
  parts add up to the recorded total; the report shows what fell outside every step. A model switch
  inside a step is priced message by message.
- **Without a recorded cost**, the rate card alone prices the tokens and the figure says
  «estimated». A model with no rate shows its tokens and «unpriced», and the block's total says
  «incomplete», never a lower number. A rate card older than 90 days warns; `retro.prices` in
  `.aidt/config.json` overrides it.
- **No records** (another machine, a cloud session that ended, Copilot): «No session records for
  this block: cost and model unknown», and the rest of the report.
- With both cost and findings, it shows what a defect cost at the stage that caught it. Model advice
  (raise or lower an agent's tier) appears only with measured cost and results for that agent, in
  both directions, and after a change the next retros compare passes and escaped defects before and
  after.

The records are read from `CLAUDE_CONFIG_DIR` or `~/.claude` (`retro.sessions`), only in the
folders of this repository and its worktrees. Only counts, models, times and branch names are kept:
never the text of a conversation. `aidt retro` runs offline and sends nothing. With a subscription,
the cost at API prices is a reference, not a bill.

## Limits

- Candidates are not verdicts: a refactor of yesterday's lines looks like a correction, so the agent
  reads them before concluding.
- A squashed or rebased history makes every age 0; a commit with more than `retro.maxHunks` (200)
  hunks is listed as a bulk change and not analysed.
- Releases are tags (`retro.releaseTags`); without tags it says «no releases found». A release-prep
  commit is not a release.
- The user's own catches are in no record, so they are not counted.
- Claude Code's record format is not documented and can change; a line that does not parse is
  counted, not fatal. GitHub Copilot keeps no local record: its cost is «unknown».
- Pull request comments and CI history are not read (no network in version 1).
- Under 20 commits it says there is not enough history for trends.
