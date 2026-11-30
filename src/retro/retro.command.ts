import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type CliContext, print, UsageError } from "../shared/cli/cli-context.ts";
import { git } from "../shared/git/git.ts";
import { advise } from "./retro-advice.ts";
import { findCorrections } from "./retro-corrections.ts";
import { type BlockCost, blockCost } from "./retro-cost.ts";
import { buildDigest } from "./retro-digest.ts";
import { readHistory } from "./retro-history.ts";
import { markStep } from "./retro-mark.ts";
import { escaped, lessonsCovering, readRecords } from "./retro-records.ts";
import { formatReport } from "./retro-report.ts";
import { readSessions } from "./retro-sessions.ts";
import { readShallow } from "./retro-shallow.ts";
import {
  closeRetro,
  lock,
  readStore,
  rejectProposal,
  tierChanges,
  withoutRejected,
} from "./retro-store.ts";

const DEFAULTS = { recentDays: 14, maxHunks: 200, minCases: 5, digestBudget: 8000 };

const currentBranch = async (root: string) =>
  (await git(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();

/** `aidt retro mark start|end <agent>`: the step's agent and time, in the task's state (R12). */
async function markCommand(context: CliContext, args: string[]): Promise<number> {
  const [action, agent] = args;
  if ((action !== "start" && action !== "end") || !agent) {
    throw new UsageError("Use: aidt retro mark start|end <agent>");
  }
  const session = context.flags.session;
  const result = await markStep(context.root, await currentBranch(context.root), {
    action,
    agent,
    at: new Date().toISOString(),
    ...(session ? { sessionId: session } : {}),
  });
  if (!result.ok) return print(result.error) + 1;
  return print(`Step ${action === "start" ? "started" : "ended"}: ${agent}.`);
}

async function costs(root: string, records: Awaited<ReturnType<typeof readRecords>>) {
  const sessions = await readSessions(root);
  const now = Math.floor(Date.now() / 1000);
  const byTask = new Map<string, BlockCost>();
  for (const task of records.tasks) {
    const state = { branch: task.branch, steps: task.steps, now };
    byTask.set(task.task, blockCost(sessions, state));
  }
  return byTask;
}

const ADVISED = ["refiner", "planner", "builder", "reviewer", "qa"];

/** Each agent's tier: `models.agents` in the config, else the installed agent's own. */
async function tiersOf(context: CliContext): Promise<Record<string, string>> {
  const tiers: Record<string, string> = {};
  for (const agent of ADVISED) {
    const path = join(context.root, context.config.sync.agents, `${agent}.md`);
    const file = await readFile(path, "utf8").catch(() => "");
    const tier = context.config.models.agents?.[agent] ?? /^tier:\s*(\w+)/m.exec(file)?.[1];
    if (tier) tiers[agent] = tier;
  }
  return tiers;
}

const head = async (root: string) => (await git(root, ["rev-parse", "HEAD"])).trim();

/** `aidt retro close`: remembers this retro, so the next one examines only what is new (R8). */
async function closeCommand(context: CliContext): Promise<number> {
  const commit = await head(context.root);
  const tiers = await tiersOf(context);
  await closeRetro(context.root, { at: new Date().toISOString(), commit, tiers });
  return print(`Retro closed at ${commit.slice(0, 7)}: the next one starts there.`);
}

/** `aidt retro reject <id> "<reason>" [evidence…]`: not proposed again without new evidence (R22). */
async function rejectCommand(context: CliContext, args: string[]): Promise<number> {
  const [id, reason, ...evidence] = args;
  if (!id || !reason) throw new UsageError('Use: aidt retro reject <id> "<reason>" [evidence…]');
  await rejectProposal(context.root, { id, reason, at: new Date().toISOString(), evidence });
  return print(`Rejected ${id}: it is not proposed again unless new evidence appears.`);
}

/** `aidt retro`: the digest of what is new, printed or as `--json`. One retro at a time. */
async function reportCommand(context: CliContext): Promise<number> {
  const unlock = await lock(context.root);
  try {
    return await report(context);
  } finally {
    await unlock();
  }
}

type Store = Awaited<ReturnType<typeof readStore>>;

/** What to examine: after `--since`, else after the last retro; `nothing` when nothing is new. */
async function scopeOf(root: string, since: string | undefined, store: Store) {
  const last = store.retros.at(-1);
  if (since || !last) return { since, label: since };
  const date = last.at.slice(0, 10);
  const fresh = await git(root, ["rev-list", "--count", `${last.commit}..HEAD`]);
  if (Number(fresh.trim()) === 0) return { nothing: `Nothing new since the retro of ${date}.` };
  return { since: last.commit, label: `the retro of ${date} (${last.commit.slice(0, 7)})` };
}

/** The clone's state, after fetching the missing history only when asked (R5). */
async function shallowState(root: string, unshallow: boolean | undefined) {
  const shallow = await readShallow(root);
  if (!shallow.shallow || !unshallow) return shallow;
  await git(root, ["fetch", "--unshallow", "--quiet"]);
  return readShallow(root);
}

async function report(context: CliContext): Promise<number> {
  const { root, flags } = context;
  const store = await readStore(root);
  const { since, label, nothing } = await scopeOf(root, flags.since, store);
  if (nothing) return print(nothing);
  const shallow = await shallowState(root, flags.unshallow);
  const history = await readHistory(root, {
    maxHunks: DEFAULTS.maxHunks,
    config: context.config,
    ...(since ? { since } : {}),
  });
  if (!history.ok) throw new UsageError(history.error);
  const corrections = findCorrections(history.value, { recentDays: DEFAULTS.recentDays });
  const records = await readRecords(root);
  const digest = buildDigest({
    commits: history.value.commits.length,
    ...(label ? { since: label } : {}),
    shallow,
    corrections,
    lessons: await lessonsCovering(root, corrections),
    records,
    escaped: escaped(records, corrections),
    costs: await costs(root, records),
    minCases: DEFAULTS.minCases,
    digestBudget: DEFAULTS.digestBudget,
  });
  advise(digest, records, await tiersOf(context), tierChanges(store), DEFAULTS.minCases);
  const { shown, hidden } = withoutRejected(digest.advice ?? [], store);
  if (digest.advice) digest.advice = shown;
  if (hidden.length > 0) digest.rejected = hidden;
  return print(flags.json ? JSON.stringify(digest, null, 2) : formatReport(digest));
}

export async function retroCommand(context: CliContext, rest: string[]): Promise<number> {
  const [action, ...args] = rest;
  if (action === "mark") return markCommand(context, args);
  if (action === "close") return closeCommand(context);
  if (action === "reject") return rejectCommand(context, args);
  if (action === undefined) return reportCommand(context);
  throw new UsageError(`Unknown retro action "${action}". Use: aidt retro [mark|close|reject]`);
}
