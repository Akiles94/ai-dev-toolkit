import type { Digest } from "./retro-digest.ts";
import type { Records } from "./retro-records.ts";

const TIERS = ["efficient", "balanced", "max"];
/** The stage whose agent catches a defect, and the agent that wrote what was corrected. */
const STAGES = ["reviewer", "qa"] as const;

/** What a defect cost at the stage that caught it (R15). */
export interface DefectCost {
  stage: string;
  defects: number;
  /** Absent when the stage's cost or its defects were not measured. */
  perDefectUSD?: number;
  note?: string;
}

/** A tier change proposed for one agent, with the tasks that justify it (R21). */
export interface TierAdvice {
  /** `tier:<agent>:<to>`: what `aidt retro reject` names. */
  id: string;
  agent: string;
  from: string;
  to: string;
  why: string;
  evidence: string[];
}

/** A tier change already applied: the next retro checks it. */
export interface TierChange {
  agent: string;
  from: string;
  to: string;
  /** ISO 8601. */
  at: string;
}

type TaskView = Exclude<Digest["tasks"], "not available">[number];

/** Adds cost per defect and tier advice to a digest that has workflow records. */
export function advise(
  digest: Digest,
  records: Records,
  tiers: Record<string, string>,
  changes: TierChange[],
  minCases: number,
): void {
  if (digest.tasks === "not available") return;
  digest.defectCosts = defectCosts(digest.tasks);
  digest.advice = [
    ...tierAdvice(digest.tasks, records, tiers, minCases),
    ...checkChanges(digest.tasks, records, changes, minCases),
  ];
}

/** The agent's recorded cost in a block, or `undefined` when it was not measured or is unpriced. */
function agentCost(task: TaskView, agent: string): number | undefined {
  if (!task.cost.known) return undefined;
  const rows = task.cost.rows.filter((r) => r.agent === agent);
  if (rows.length === 0 || rows.some((r) => r.costUSD === undefined)) return undefined;
  return rows.reduce((total, r) => total + (r.costUSD ?? 0), 0);
}

const count = (task: TaskView, prefix: string) =>
  Object.entries(task.findings)
    .filter(([key]) => key.startsWith(prefix))
    .reduce((total, [, n]) => total + n, 0);

/** Cost per defect for each stage, only where both the cost and the defects were measured. */
export function defectCosts(tasks: TaskView[]): DefectCost[] {
  const out: DefectCost[] = STAGES.map((stage) => {
    const measured = tasks.filter((t) => agentCost(t, stage) !== undefined);
    const defects = measured.reduce((total, t) => total + count(t, stage), 0);
    const all = tasks.reduce((total, t) => total + count(t, stage), 0);
    if (measured.length === 0 || defects === 0) {
      return { stage, defects: all, note: "not measured: no cost or no defects recorded for it" };
    }
    const cost = measured.reduce((total, t) => total + (agentCost(t, stage) ?? 0), 0);
    return { stage, defects, perDefectUSD: cost / defects };
  });
  const after = tasks.reduce((total, t) => total + count(t, "after-merge"), 0);
  out.push({
    stage: "after-merge",
    defects: after,
    note: "not measured: a correction outside the workflow has no recorded cost",
  });
  return out;
}

/** Whether the agent's output in this task was corrected by a later stage. */
function corrected(agent: string, task: TaskView, records: Records): boolean | undefined {
  const record = records.tasks.find((r) => r.task === task.task);
  if (agent === "refiner") return record?.revised.spec;
  if (agent === "planner") return record?.revised.plan;
  if (agent === "builder") return count(task, "") > 0;
  if (agent === "reviewer") return count(task, "qa") + count(task, "after-merge") > 0;
  if (agent === "qa") return count(task, "after-merge") > 0;
  return undefined;
}

const step = (tier: string, by: number) => TIERS[TIERS.indexOf(tier) + by];

/** Raise or lower an agent's tier, only with measured cost and results for it, both ways. */
export function tierAdvice(
  tasks: TaskView[],
  records: Records,
  tiers: Record<string, string>,
  minCases: number,
): TierAdvice[] {
  const advice: TierAdvice[] = [];
  for (const [agent, tier] of Object.entries(tiers)) {
    const measured = tasks.filter((t) => agentCost(t, agent) !== undefined);
    const results = measured.map((t) => ({ task: t.task, hit: corrected(agent, t, records) }));
    if (results.length < minCases || results.some((r) => r.hit === undefined)) continue;
    const hits = results.filter((r) => r.hit).length;
    const to = hits === 0 ? step(tier, -1) : hits * 2 >= results.length ? step(tier, 1) : undefined;
    if (!to) continue;
    const why =
      hits === 0
        ? `its output was never corrected in ${results.length} tasks`
        : `its output was corrected in ${hits} of ${results.length} tasks`;
    const evidence = results.map((r) => r.task);
    advice.push({ id: `tier:${agent}:${to}`, agent, from: tier, to, why, evidence });
  }
  return advice;
}

const startOf = (records: Records, task: string, agent: string) =>
  records.tasks.find((r) => r.task === task)?.steps.find((s) => s.agent === agent)?.startedAt;

/** After a tier change: passes and escaped defects before and after; back if neither dropped. */
export function checkChanges(
  tasks: TaskView[],
  records: Records,
  changes: TierChange[],
  minCases: number,
): TierAdvice[] {
  const back: TierAdvice[] = [];
  for (const change of changes) {
    const side = (after: boolean) =>
      tasks.filter((t) => {
        const start = startOf(records, t.task, change.agent);
        return start !== undefined && start >= change.at === after;
      });
    const [before, after] = [side(false), side(true)];
    const sections = (list: TaskView[]) =>
      list.flatMap((t) =>
        Object.values(t.passes).filter((p): p is number => p !== "not available"),
      );
    if (sections(before).length < minCases || sections(after).length < minCases) continue;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const passes = [mean(sections(before)), mean(sections(after))];
    const escaped = [before, after].map((l) => l.reduce((n, t) => n + count(t, "after-merge"), 0));
    if ((passes[1] ?? 0) < (passes[0] ?? 0) || (escaped[1] ?? 0) < (escaped[0] ?? 0)) continue;
    const cost = [before, after].map((l) => mean(l.map((t) => agentCost(t, change.agent) ?? 0)));
    back.push({
      id: `tier:${change.agent}:${change.from}`,
      agent: change.agent,
      from: change.to,
      to: change.from,
      why: `since ${change.at.slice(0, 10)} passes went ${passes[0]?.toFixed(1)} → ${passes[1]?.toFixed(1)} and escaped defects ${escaped[0]} → ${escaped[1]}, at $${((cost[1] ?? 0) - (cost[0] ?? 0)).toFixed(2)} more per task`,
      evidence: after.map((t) => t.task),
    });
  }
  return back;
}
