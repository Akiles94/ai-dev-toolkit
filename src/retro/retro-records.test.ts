import { describe, expect, it } from "vitest";
import { escaped, lessonsCovering, readRecords } from "./retro-records.ts";
import { correction, corrections } from "./testing/corrections.ts";
import { fixture } from "./testing/history-repo.ts";

const state = (branch: string, phase: string, sections: object[], approvals = {}) =>
  JSON.stringify({ version: 1, branch, mode: "full", phase, sections, approvals });

const guide = (verdict: string, findings: string) =>
  `# S1 · Orders\n\n> Verdict: ${verdict} · Reviewed commit: \`abc1234\`\n\n## Findings\n\n${findings}\n## Quality\n\n### 🟡 a suggestion, not a finding · \`a.ts:1\`\n`;

const qa = (pass: number, rows: string) =>
  `# QA · orders · block · pass ${pass}\n\n## Findings\n\n| Id | Sev. | Where | In one line |\n|---|---|---|---|\n${rows}`;

describe("readRecords", () => {
  it("R6: passes, findings and who caught each; a missing record is not zero", async () => {
    const f = fixture();
    const sections = [
      { id: "S1", name: "Orders", status: "reviewed", verdict: "PASS", commit: "abc1234" },
    ];
    f.commit(0, "docs: plan", {
      ".aidt/tasks/feat-orders/state.json": state("feat/orders", "done", sections, {
        spec: "2026-01-01T12:00:00Z",
      }),
      ".aidt/tasks/feat-orders/review/s01-orders.md": guide(
        "FAIL",
        "### 🔴 a real bug · `a.ts:3`\n",
      ),
    });
    f.commit(1, "docs: review again", {
      ".aidt/tasks/feat-orders/spec.md": "approved spec\n",
      ".aidt/tasks/feat-orders/review/s01-orders.md": guide(
        "PASS",
        "### 🔴 a real bug · `a.ts:3`\n### 🟡 worth a look · `a.ts:9`\n",
      ),
    });
    f.commit(2, "docs: qa and another task", {
      ".aidt/tasks/feat-orders/spec.md": "spec changed after its approval\n",
      ".aidt/tasks/feat-orders/qa/block-orders.md": qa(
        1,
        "| QA-01 | 🔴 | x | y |\n| QA-02 | ℹ️ | x | y |\n",
      ),
      ".aidt/tasks/feat-orders/qa/block-orders-pass2.md": qa(2, "| QA-01 | 🟡 | x | y |\n"),
      ".aidt/tasks/feat-orders/qa/notes.md": "just notes\n",
      ".aidt/tasks/feat-wip/state.json": state("feat/wip", "build", [
        { id: "S1", name: "W", status: "pending" },
      ]),
      ".aidt/tasks/feat-bad/state.json": "{ broken",
      // An index file and a folder with no state are not tasks, and not unreadable either.
      ".aidt/tasks/README.md": "# Tasks\n",
      ".aidt/tasks/feat-old/spec.md": "# An old spec\n",
    });

    const records = await readRecords(f.repo);
    const [orders, wip] = records.tasks;
    expect(records.tasks.map((t) => t.task)).toEqual(["feat-orders", "feat-wip"]);
    expect(orders?.steps).toEqual([]);
    expect(orders?.revised).toEqual({ spec: true, plan: false });
    expect(orders?.sections).toEqual([{ id: "S1", verdict: "PASS", commit: "abc1234", passes: 2 }]);
    expect(orders?.qaPasses).toBe(2);
    expect(orders?.findings.map((x) => [x.by, x.severity])).toEqual([
      ["reviewer", "high"],
      ["reviewer", "medium"],
      ["qa", "medium"],
      ["qa", "high"],
      ["qa", "note"],
    ]);
    expect(orders?.inProgress).toBe(false);
    // No review guide and no qa folder: «not available», never 0.
    expect(wip?.inProgress).toBe(true);
    expect(wip?.sections[0]).not.toHaveProperty("passes");
    expect(wip).not.toHaveProperty("qaPasses");
    expect(records.unreadable).toEqual([
      ".aidt/tasks/feat-bad/state.json",
      ".aidt/tasks/feat-orders/qa/notes.md",
    ]);

    // A later correction of the code that section passed escaped the review.
    const found = escaped(
      records,
      corrections(
        correction("fff0001", { files: ["a.ts"] }, ["abc1234ffff"]),
        // The fix of a QA finding, made as a section of a later task, is not an escaped defect.
        correction("abc1234aaaa", { files: ["a.ts"] }, ["abc1234ffff"]),
      ),
    );
    expect(found).toEqual([
      { by: "after-merge", task: "feat-orders", section: "S1", source: "fff0001" },
    ]);
  });

  it('R7: a correction on a file a lesson cites is "a lesson existed"', async () => {
    const f = fixture();
    f.commit(0, "docs: lessons", {
      "GOTCHAS.md": "- Check `exists` before reading in `src/orders/guard.ts`.\n",
      "AGENTS.md": "Run `npm test`. Code lives in `src`.\n",
      ".aidt/lessons/payments.md": "## L-p-1 · Round at the end\n- Applies to: src/payments/\n",
    });
    const found = await lessonsCovering(
      f.repo,
      corrections(
        correction("c1", { files: ["src/orders/guard.ts"] }),
        correction("c2", { files: ["src/payments/total.ts"] }),
        correction("c3", { files: ["src/users/name.ts"] }),
      ),
    );
    expect(found).toEqual([
      { sha: "c1", lesson: "GOTCHAS.md" },
      { sha: "c2", lesson: ".aidt/lessons/payments.md" },
      { sha: "c3", lesson: undefined },
    ]);
  });
});
