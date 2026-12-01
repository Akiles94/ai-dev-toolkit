<!--
  Template: .aidt/retro/<YYYY-MM-DD>.md · written by the retro agent from `aidt retro --json`.
  Rules for the agent:
  - Every figure keeps its n and source; under retro.minCases, «not enough data» and the cases.
  - No names: the process, never people.
  - Proposals mechanical first; each one with its id, stage, evidence and its sign of success.
  Delete these comments when filling the template.
-->
# Retro · {{date}} · since {{since}}

> Commits examined: {{commits}} · Candidates read: {{opened}} of {{candidates}} · History: {{complete or partial}}

## What went wrong

| Mistake | Cases | Caught by | A lesson existed | Earliest stage |
|---|---|---|---|---|
| … | {{n}} · {{commits}} | reviewer / QA / user / after the merge | yes ({{lesson}}) / no | … |

## Cost and model

<!-- Per block, agent and model, from the digest; «unknown» where there are no records. -->

## Lessons judged

- None

## Proposals

### {{id}} · {{stage}} · {{mechanical check / lesson / agent-file diff / setting}}
**Change:** …
**Evidence:** …
**Worked if:** …
**Why not mechanical:** (only for text)
**Single evidence:** (only under retro.minCases: the recorded finding, and what would show it was wrong)
**Diff:** (only for an agent file: the unified diff of `.aidt/agents/<agent>.md`, and the cost: `aidt add` keeps the file)

## Rejected before

- None
