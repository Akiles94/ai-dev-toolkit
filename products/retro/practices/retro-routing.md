# Retro routing

How the `retro` agent turns what went wrong into changes. One rule above the rest: a mistake is sent
to the **earliest stage** where it could have been avoided or caught, because each later stage
costs more (the digest's «cost per defect» shows how much more when it is measured).

## The stages

| Stage | The change | Use it when |
|---|---|---|
| Refiner (`refine`) | A question the refiner always asks | The spec never said what was wanted (a rule, a limit, an edge case) |
| Planner (`plan`) | An item of the plan check | The plan never listed something the code needed (time rules, migrations, a second caller) |
| Builder (`build`) | A lesson for the builder about the code area | The intent was clear and the code got it wrong in a known place |
| Reviewer (`review`) | An item of the reviewer's checklist | The mistake was visible in the diff and the review let it through |
| QA (`qa`) | An item of the QA's brief | Only using the product shows it (journeys, seams between flows) |
| Setting | A config value, a tier, a budget | The process, not the code: a limit too loose, an agent on the wrong tier |

Lessons for the first five are entries of `.aidt/lessons/`, tagged with their stages and the files
they are about: an agent loads only the entries for the code its task touches. The retro never
edits the toolkit's agent files: `aidt add` never overwrites them, so a project that edits them
stops getting the toolkit's updates.

## Mechanical first

A check works whether or not an agent reads it. Before any text, ask whether a **test**, a **lint
rule** or a **dependency rule** can catch the mistake, and propose that first, with the test or rule
written out. Propose only text when no check can say it, and say why («depends on what the user
meant», «no tool sees it»). A lesson whose mistake came back («did not work») goes mechanical or to
an earlier stage, never into longer text.

## Evidence and its end

- Every proposal cites its evidence: commits, tasks, findings. Under `retro.minCases` cases, list
  the cases and say «not enough data» instead of a trend.
- Every lesson says what would show it worked. The next retro judges it: «did not work» when its
  mistake came back; «can be deleted» when it stayed quiet for `retro.quietBlocks` retros and a
  check covers it. The lessons layer must not only grow.

## Model advice

Only with measured cost and results for that agent, never by feel. Both ways: an agent whose output
is never corrected may go down a tier, one corrected half the time or more may go up. After a change,
the next retros compare passes and escaped defects before and after, and propose to undo it, with
its extra cost, when neither dropped.

## Rejected proposals

The user says yes or no to each proposal. A no is saved with its reason (`aidt retro reject`) and the
proposal is not made again unless new evidence appears; then name that evidence.

## General lessons

A lesson that would help any project is offered as the draft of an issue for the toolkit
(`aidt retro draft`). The draft names no project, path, person or code. Nothing is sent: the user
opens it if they agree.

## When to offer it

Offer the retro when a block closes (its sections delivered), in one line, and run it whenever the
user asks. Never run it, and never change anything, in the middle of a task.
