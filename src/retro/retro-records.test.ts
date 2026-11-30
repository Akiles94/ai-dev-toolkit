import { describe, expect, it } from "vitest";
import type { Corrections } from "./retro-corrections.ts";
import { escaped, lessonsCovering, readRecords } from "./retro-records.ts";
import { fixture } from "./testing/history-repo.ts";

const state = (branch: string, phase: string, sections: object[]) =>
  JSON.stringify({ version: 1, branch, mode: "full", phase, sections });

const guide = (verdict: string, findings: string) =>
  `# S1 · Orders\n\n> Verdict: ${verdict} · Reviewed commit: \`abc1234\`\n\n## Findings\n\n${findings}\n## Quality\n\n### 🟡 a suggestion, not a finding · \`a.ts:1\`\n`;

const qa = (pass: number, rows: string) =>
  `# QA · orders · block · pass ${pass}\n\n## Findings\n\n| Id | Sev. | Where | In one line |\n|---|---|---|---|\n${rows}`;

function correction(sha: string, files: string[], rewrites: string[] = []) {
  return {
    sha,
    subject: "x",
    committedAt: 0,
    hint: false,
    ageDays: 1,
    testTouched: false,
    files,
    released: false,
    chain: 1,
    rewrites: rewrites.map((r) => ({ sha: r, lines: 3, writtenAt: 0, ageDays: 1 })),
  };
}

const corrections = (...candidates: ReturnType<typeof correction>[]): Corrections => ({
  candidates,
  chains: [],
  notTraceable: [],
  bulk: [],
  releases: false,
});

describe("readRecords", () => {
  it("R6: passes, findings and who caught each; a missing record is not zero", async () => {
    const f = fixture();
    const sections = [
      { id: "S1", name: "Orders", status: "reviewed", verdict: "PASS", commit: "abc1234" },
    ];
    f.commit(0, "docs: plan", {
      ".aidt/tasks/feat-orders/state.json": state("feat/orders", "done", sections),
      ".aidt/tasks/feat-orders/review/s01-orders.md": guide(
        "FAIL",
        "### 🔴 a real bug · `a.ts:3`\n",
      ),
    });
    f.commit(1, "docs: review again", {
      ".aidt/tasks/feat-orders/review/s01-orders.md": guide(
        "PASS",
        "### 🔴 a real bug · `a.ts:3`\n### 🟡 worth a look · `a.ts:9`\n",
      ),
    });
    f.commit(2, "docs: qa and another task", {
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
    });

    const records = await readRecords(f.repo);
    const [orders, wip] = records.tasks;
    expect(records.tasks.map((t) => t.task)).toEqual(["feat-orders", "feat-wip"]);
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
    const found = escaped(records, corrections(correction("fff0001", ["a.ts"], ["abc1234ffff"])));
    expect(found).toEqual([{ by: "after-merge", section: "S1", source: "fff0001" }]);
  });

  it('R7: a correction on a file a lesson cites is "a lesson existed"', async () => {
    const f = fixture();
    f.commit(0, "docs: lessons", {
      "GOTCHAS.md": "- Check `exists` before reading in `src/orders/guard.ts`.\n",
      "AGENTS.md": "Run `npm test`. Code lives in `src`.\n",
      ".aidt/lessons/payments.md": "- Round at the end: `src/payments/`\n",
    });
    const found = await lessonsCovering(
      f.repo,
      corrections(
        correction("c1", ["src/orders/guard.ts"]),
        correction("c2", ["src/payments/total.ts"]),
        correction("c3", ["src/users/name.ts"]),
      ),
    );
    expect(found).toEqual([
      { sha: "c1", lesson: "GOTCHAS.md" },
      { sha: "c2", lesson: ".aidt/lessons/payments.md" },
      { sha: "c3", lesson: undefined },
    ]);
  });
});
