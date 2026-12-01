# retro · A retrospective that learns from the project and feeds the workflow

> Branch: `claude/admiring-gates-ttg92l` · Source: conversation with the maintainer, 27/11/2026 · Mode: full · Status: approved (27/11/2026; R10, R19 and R28 reworded and R30 added when the plan was approved, 29/11/2026; R28 reworded again at S13, 01/12/2026: the second run is a public project)

## Goal

A developer, on a project that has used the toolkit for a month or for a day, asks for a
retrospective and gets: what went wrong and where it was caught, what the AI work cost and which
model did it, and concrete, approved changes to the rules the agents read, so the same mistake is
not made twice and each agent runs on the model it needs.

## Context

- **Today the loop is manual.** In the first real project (a private project, called «project A» here because this repository is public), a mistake becomes a rule only
  when someone notices: 162 entries in a gotchas file (69 KB) were added by hand in 10 days,
  and the last lesson (a commit about time rules in its catalogue) reached the reviewer's checklist, the
  QA's brief and the plan check one by one. Nothing reads across blocks to find what repeats.
- **There is a before the workflow.** None of project A's 40 task folders has a spec or a
  state; ai-dev-toolkit itself has no `.aidt/` and 175 commits. The retro must work from git alone
  and get better as records appear.
- **Git alone already says useful things.** On ai-dev-toolkit, tracing each of the 28 `fix` commits
  back to the commit that wrote the lines it changed shows a chain of five `qa` fixes, each
  correcting the previous one (proxy, end of a walk, cut answers), and chains of three in `demo` and
  `context`, all on background processes, proxies and Ctrl+C. Four fixes touched no test. But
  Project A's 89 subjects starting with the same word show that a project's commit messages cannot be relied
  on to say which commits are fixes.
- **Cost and model are recorded, just not in the repository.** Claude Code writes, on the
  developer's machine, every message with its model, its tokens (fresh input, cache reads, cache
  writes, output), its branch and its time. One session already shows a model switch halfway
  (40 messages on one model, 9 on another). It does not say which toolkit agent was running, and
  GitHub Copilot leaves no such record. Git only keeps the session's model as a commit trailer
  (project A: 233 commits with one model, 19 with another), which mixes every agent of the session.
- **The toolkit installs prompts the project edits.** `aidt add` never overwrites a file the project
  has, so lessons written into an agent's file split the project from the toolkit's updates.

## Requirements

**Evidence, on any project**

- **R1** `aidt retro` produces a report on a project that has only git history: no `.aidt/`, no
  workflow records, no rules file.
- **R2** It finds the changes that corrected earlier work by what they rewrite (lines written
  recently or already released), not by the words of the commit message. A message that says `fix`
  is a hint and never a condition.
- **R3** For each corrected change it reports: how long the corrected lines had lived, whether the
  correction touched a test, whether it corrects an earlier correction (a chain), and whether the
  corrected lines had reached a release.
- **R4** A change that only adds lines cannot be traced; it is counted apart as «not traceable»,
  never dropped and never guessed.
- **R5** On a partial clone it says how much history is missing and offers to fetch it, with the
  user's yes. It never presents totals of a partial history as complete.
- **R6** When the workflow's records exist (task states, review indexes, QA reports) it adds, for
  each section and block: how many review passes it took to PASS, the findings by severity, and who
  caught each one (the reviewer, the QA, the user, or it was found after the merge). A record that
  does not exist is reported as «not available», never as zero.
- **R7** When the project has rules files or lessons (`AGENTS.md`, `CLAUDE.md`, a gotchas file) it
  tells apart a mistake that a lesson already covered and was not followed from a mistake no lesson
  covers.
- **R8** Each retro is saved with its date and the commit it reached; the next one examines only
  what is new since then, and says «nothing new» when that is the case.

**Cost, model and metrics**

- **R9** With Claude Code's session records on the machine, the report gives, per block, per agent
  and per model: tokens (fresh, cached, output), cost at API prices, and agent time.
- **R10** Cost is what Claude Code recorded for the session, per model, split between agents by
  their tokens and shown with the gap to the recorded total. Where it recorded none, cost is tokens
  times a dated rate card (shipped with the toolkit, overridable in `.aidt/config.json`) and says
  «estimated». It warns when the rate card is older than 90 days. A model with no rate shows its
  tokens and «unpriced», never $0.
- **R11** When the records are not there (another machine, a cloud session that ended, Copilot) the
  report says what is missing and shows only what is known. It never fills the gap with an estimate
  shown as a measure.
- **R12** Each workflow step leaves in the task's state the agent that ran it and when it started
  and ended, so the tokens of those minutes are attributed to that agent. A model switch in the
  middle of a step is priced message by message.
- **R13** Every figure in the report shows how many cases it comes from and where they come from.
  Under a minimum number of cases (default 5, configurable) it says «not enough data» instead of
  showing a trend.
- **R14** The report measures the process, never people: no figure, table or sentence ranks or
  names who wrote a defect.
- **R15** When both are measured, it shows what a defect cost at the stage that caught it (a
  reviewer's finding, a QA's, one found after the merge), so the stages can be compared.

**Feeding the workflow**

- **R16** Each finding is sent to the earliest stage where it could have been avoided or caught:
  a question the refiner always asks, an item of the plan check, a lesson for the builder about the
  code area, an item of the reviewer's checklist, an item of the QA's brief, or a setting.
- **R17** When a check can be mechanical (a test, a lint or dependency rule), the retro proposes
  that first and says why when it proposes only text.
- **R18** Project lessons live in one place that the agents read, organised by agent and by code
  area. An agent reads only the lessons for the code its task touches, so reading does not grow
  with the number of lessons. The retro never edits the toolkit's agent files.
- **R19** Each lesson has an id, the evidence that created it, its date, and what would show it
  worked. What an agent loads for its task has its own size budget (default 1,500 tokens), which
  the retro checks; the lessons are read on demand and are not part of what every session reads.
- **R20** The next retro judges each lesson: the mistake repeated → propose to make it mechanical or
  move it earlier; it did not repeat over several blocks and a mechanical check covers it → propose
  to delete the text.
- **R21** Model advice (raise or lower an agent's tier) appears only with measured cost and results
  for that agent, and in both directions: an agent whose output is never corrected may be lowered.
  After a change it compares the passes and the escaped defects before and after, and proposes to
  undo it if there is no improvement.
- **R22** Nothing is applied without the user's yes on each proposal. A rejected proposal is saved
  with its reason and is not proposed again unless new evidence appears.
- **R23** A lesson that is not about this project (it would help any project) is offered as the draft
  of an issue for the toolkit. The draft names no project, path, person or code, and nothing is sent
  without the user's yes.
- **R24** The retro is offered when a block closes and runs whenever the user asks; it never runs,
  and never changes anything, in the middle of a task.

**Privacy, installation and documentation**

- **R25** It runs offline and sends nothing. It reads from session records only counts, models,
  branches and times, never the conversation's content, and writes none of it in the report.
- **R26** `npx @akiles94/ai-dev-toolkit add retro` installs it like every other product, on Claude
  Code and Copilot, without touching files the project already has.
- **R27** The toolkit documents it as it does its other products: a page `docs/retro.md` (what it
  does step by step, a real run, cost and model measured and how, its limits), a row in the
  README's table and quick start, its section in `docs/design.md`, its commands in `docs/cli.md`,
  and an entry in the CHANGELOG.
- **R28** The documentation's two real runs are ai-dev-toolkit (git only) and a public project with
  full workflow records (the examples repository), kept in the examples repository, with the agent's
  cost measured and how it was measured. No private project's content appears in the documentation,
  the examples or the fixtures.
- **R29** `npm run verify` stays green: its tests cover each requirement above, and the product's
  agent and templates are covered like the other products'.

**Its own cost**

- **R30** The retro's own cost is bounded: the digest has a size budget (default 8,000 tokens) in
  which the most significant candidates come first and the rest are only counted, and the agent
  opens at most a set number of candidate diffs (default 15). Both are settings.

## Acceptance criteria

| Req | Given | When | Then |
|---|---|---|---|
| R1, R2 | ai-dev-toolkit: 175 commits, 28 starting with `fix`, no `.aidt/` | `aidt retro` | A report with the chains found (the five `qa` fixes among them), the 4 corrections without a test, and no mention of «workflow records not found» as an error |
| R2 | Project A: 89 subjects start with the same word, among them one saying a reminder is sent once when tapped twice at once | `aidt retro` | That commit is among the corrections because it rewrites 24 lines written the same day by another commit, though its subject has no `fix` |
| R3 | A correction 5 days after a commit written on 10/11, with a release on 12/11 | `aidt retro` | It is listed as «reached a release»; a second one corrected the same day it was written is listed as «never left the branch» |
| R4 | 4 of the 28 `fix` commits only add lines, among them `fix(cli): stop quietly when the reader of the output goes away` | `aidt retro` | Those 4 are counted under «not traceable» and the other 24 are analysed |
| R5 | Project A's clone is shallow and starts on 17/11/2026, the project on 04/11/2026 | `aidt retro` | «Partial history: the first 13 days are missing»; offers `git fetch --unshallow`; on «no», all totals carry «since 17/11» |
| R6 | A task of project A with its QA reports and 3 passes | `aidt retro` | Its passes, its findings by severity and who caught each; a project without `review/` shows «not available» there, not 0 |
| R7 | A mistake about a missing `exists` guard, and a lesson about it already in its gotchas file | `aidt retro` | It is listed under «a lesson existed»; a mistake with no related lesson, under «no lesson covers it» |
| R8 | A retro made on 20/11, and 6 new commits since | `aidt retro` | Only those 6 are examined; with none: «Nothing new since the retro of 20/11» |
| R9, R12 | A block where the refiner ran 14:00–14:05 on one model and the builder 14:05–14:40 | `aidt retro` | One row per agent with its tokens, model, cost and 5 min / 35 min of time |
| R10 | A model with no row in the rate card | `aidt retro` | Its tokens appear with «unpriced» and a note to update the rate card; the block's total says «incomplete», not a lower number |
| R10 | A session whose record says it cost $1.91 over two models | `aidt retro` | The block's total is $1.91, split by agent, with the gap between the split and that total shown |
| R10 | A rate card dated 140 days ago | `aidt retro` | A warning that it is older than 90 days, naming the config key that overrides it |
| R11 | A block built in a cloud session that is gone | `aidt retro` | «No session records for this block: cost and model unknown», its review figures still shown |
| R12 | A session that changed model after message 40 of 49 | `aidt retro` | The first 40 priced on one model and the last 9 on the other |
| R13 | 3 corrections of a kind, minimum 5 | `aidt retro` | «3 cases: not enough data for a trend» and the 3 listed |
| R14 | Any project | `aidt retro` | The report contains no author name or email |
| R30 | A history with 300 candidates and a budget of 8,000 tokens | `aidt retro` | The digest holds the heaviest within the budget and says «+N more, counted only»; the agent opens at most 15 diffs |
| R16 | Findings: 4 corrections of date rules the plan never listed | `aidt retro` | One proposal for the plan check's list, citing the 4 commits |
| R17 | The finding «a focused title shows a box» | `aidt retro` | It proposes a test that fails on the box, before any text |
| R18 | 162 lessons, a task that touches only `src/orders` | An agent starts the task | It reads the lessons of that area and the general ones, not the 162 |
| R20 | A lesson added on 20/11; its mistake appears again on 25/11 | The next `aidt retro` | It is marked «did not work» with both dates, and proposes a mechanical check |
| R21 | The reviewer on the default tier; 3 sections with 2 passes each and no escaped defects, then the tier raised | The next `aidt retro` | It compares passes and escaped defects before and after; if they did not drop, it proposes to go back and shows the extra cost |
| R21 | The refiner's specs never corrected in 8 tasks | `aidt retro` | It proposes `efficient` for the refiner, with the 8 tasks as evidence |
| R22 | A proposal the user rejects with «too specific» | The next retro | It is not proposed again, and the report lists it as rejected with that reason |
| R23 | A lesson «close what you start in the background, test closing and failing» | `aidt retro` | A draft with that sentence and no project, path or name; not sent |
| R25 | A session record with the user's messages | `aidt retro` | The report holds no text from them |
| R26 | A project with its own edited `reviewer.md` | `aidt add retro` | `reviewer.md` is unchanged |

## Edge cases

- **Squashed or rebased history:** every line points to one big commit and every age is 0. It says
  the history cannot show the age of corrections and what it could still say (tests, chains).
- **Release markers:** tags when the project has them; otherwise none are invented. A release-prep
  commit is not a published release: in ai-dev-toolkit the fix after `chore(release): 0.6.0` was
  merged to `main` before the release was published.
- **Noise in the history:** merge commits, formatting-only commits, moved files, lockfiles, generated
  files and documentation do not count as corrections or as origins.
- **A tiny project** (under 20 commits): it says there is not enough history and shows what it has.
- **A task in progress** is left out of its block's figures and listed as «in progress».
- **Several projects' records on one machine:** only the records of this project's folder and
  branches are read.
- **A branch deleted after merging:** its block is found by its merge, and its session records by
  time and folder when the branch name is gone.
- **Subscription plans:** cost at API prices is shown as a reference, as the README already says,
  not as a bill.
- **A project in Spanish, or mixed:** nothing depends on the language of the subjects.
- **Two retros at once** on the same project: the second one stops with a clear message.

## Out of scope

- Ranking, scoring or reporting on people.
- Changing the toolkit's agent files, the project's config, or any rule without the user's yes.
- Reading the content of a conversation.
- Cost of GitHub Copilot: it keeps no local record. The report says so and still gives everything
  else.
- Calling GitHub, GitLab or any service for pull request comments or CI history (see the open
  question).
- A live dashboard, forecasts, or comparing one project with another.
- Rewriting history or the existing workflow records to add what is missing.

## Decisions

- **Git is the base, the workflow's records are an extra** (the maintainer, 27/11/2026): so it works
  on a project that starts with the toolkit. Discarded: depending on `.aidt/tasks/`.
- **A script does the counting and an agent does the judging**, as in `demo` and `qa`: the same data
  gives the same figures, and the agent spends tokens only on reading the digest. Discarded: an agent
  reading the whole history.
- **Lessons in a layer the agents read, never inside their prompts**: `aidt add` never overwrites,
  so edited prompts would split from the toolkit. Discarded: appending lessons to each agent's file.
- **The agent step's agent and time are written by the workflow itself** (R12): session records do
  not say which agent ran. Discarded: guessing it from the text of the conversation.
- **Mechanical check before text** (R17): a test works whether or not an agent reads it.
- **Evidence before a lesson, and a way out for it** (R13, R19, R20): the lessons file must not grow
  without limit.
- **Proposals, not changes** (R22): the user approves each one.
- **Counting cases, not trends, on small samples** (R13, default 5).

- **Pull request comments and CI failures are left for a later version** (27/11/2026, the
  maintainer's «dale» to the proposal): they need the network and `gh`, which the toolkit does not
  use today. Discarded: reading them in version 1 with a yes per run.
- **Copilot's cost is «unknown» in version 1** (same answer): no local record exists. Discarded: a
  manual figure per block.
- **Cost is Claude Code's recorded cost** (R10, 29/11/2026, at the plan): its session records hold the
  cost it computed per model, so totals are exact and only the split between agents is estimated.
  Discarded: tokens times a price table as the measure, which goes stale with every model.
- **The lessons budget is per task** (R19, 29/11/2026): lessons are read on demand, so they have
  their own load budget and `aidt context check` is unchanged. Discarded: a third layer that every
  session would read.
- **The retro's cost is bounded** (R30, 29/11/2026): a long history must not make the agent's reading
  grow. Discarded: giving the agent the whole digest whatever its size.
- **This repository is public and the first real project is private** (29/11/2026): the spec, the
  plan, the fixtures and the documentation name no project's content, and what is published of a
  private project's run is the maintainer's call (R28).

## Open questions

- None
