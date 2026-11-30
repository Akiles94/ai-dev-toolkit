import { describe, expect, it } from "vitest";
import { checkChanges, defectCosts, tierAdvice } from "./retro-advice.ts";
import type { Records } from "./retro-records.ts";

const TOKENS = { fresh: 1, cacheRead: 0, cacheWrite: 0, output: 1 };

/** A delivered task: the agents' recorded costs, its findings and its review passes. */
function task(name: string, costs: Record<string, number>, findings = {}, passes = {}) {
  return {
    task: name,
    passes,
    qaPasses: "not available" as const,
    findings,
    cost: {
      known: true as const,
      rows: Object.entries(costs).map(([agent, costUSD]) => ({
        agent,
        model: "m",
        messages: 1,
        tokens: TOKENS,
        costUSD,
      })),
      minutes: {},
      gapUSD: 0,
      source: "recorded" as const,
      warnings: [],
    },
  };
}

/** The records of those tasks: when each agent started, and whether spec or plan were revised. */
function records(names: string[], startedAt = "2026-11-01T00:00:00Z", revised = false): Records {
  return {
    unreadable: [],
    tasks: names.map((name) => ({
      task: name,
      branch: name,
      inProgress: false,
      sections: [],
      steps: ["refiner", "reviewer"].map((agent) => ({ agent, startedAt })),
      revised: { spec: revised, plan: false },
      findings: [],
    })),
  };
}

describe("advice", () => {
  it("R15: cost per defect by stage only when both are measured", () => {
    const tasks = [
      task("t1", { reviewer: 0.6 }, { "reviewer high": 2, "qa high": 1 }),
      task("t2", { reviewer: 0.3 }, { "reviewer medium": 1, "after-merge": 1 }),
    ];
    const costs = defectCosts(tasks);
    expect(costs[0]).toEqual({ stage: "reviewer", defects: 3, perDefectUSD: 0.3 });
    expect(costs[1]).toEqual({
      stage: "qa",
      defects: 1,
      note: "not measured: no cost or no defects recorded for it",
    });
    expect(costs[2]).toMatchObject({ stage: "after-merge", defects: 1 });
    expect(costs[2]).not.toHaveProperty("perDefectUSD");
  });

  it("R21: tier advice only with measured data, both ways, with before and after", () => {
    const eight = Array.from({ length: 8 }, (_, i) => `t${i + 1}`);
    const tasks = eight.map((name) =>
      task(name, { refiner: 0.2, builder: 1 }, { "reviewer high": 1 }),
    );
    const tiers = { refiner: "balanced", builder: "efficient", reviewer: "balanced" };
    const advice = tierAdvice(tasks, records(eight), tiers, 5);
    // The refiner's specs were never revised: lower it. The builder's code always had findings:
    // raise it. The reviewer has no measured cost: nothing is said about it.
    expect(advice).toEqual([
      {
        id: "tier:refiner:efficient",
        agent: "refiner",
        from: "balanced",
        to: "efficient",
        why: "its output was never corrected in 8 tasks",
        evidence: eight,
      },
      {
        id: "tier:builder:balanced",
        agent: "builder",
        from: "efficient",
        to: "balanced",
        why: "its output was corrected in 8 of 8 tasks",
        evidence: eight,
      },
    ]);
    // Under the minimum number of cases there is no advice at all.
    expect(tierAdvice(tasks.slice(0, 3), records(eight), tiers, 5)).toEqual([]);

    // The reviewer was raised on 20/11; three sections of 2 passes before and after, no escaped.
    const passes = { S1: 2, S2: 2, S3: 2 };
    const before = task("old", { reviewer: 0.5 }, {}, passes);
    const after = task("new", { reviewer: 1.25 }, {}, passes);
    const both = {
      unreadable: [],
      tasks: [...records(["old"]).tasks, ...records(["new"], "2026-11-25T00:00:00Z").tasks],
    };
    const change = { agent: "reviewer", from: "balanced", to: "max", at: "2026-11-20T00:00:00Z" };
    expect(checkChanges([before, after], both, [change], 3)).toEqual([
      {
        id: "tier:reviewer:balanced",
        agent: "reviewer",
        from: "max",
        to: "balanced",
        why: "since 2026-11-20 passes went 2.0 → 2.0 and escaped defects 0 → 0, at $0.75 more per task",
        evidence: ["new"],
      },
    ]);
    // Fewer passes after the change: it worked, nothing to undo.
    const better = task("new", { reviewer: 1.25 }, {}, { S1: 1, S2: 1, S3: 1 });
    expect(checkChanges([before, better], both, [change], 3)).toEqual([]);
  });
});
