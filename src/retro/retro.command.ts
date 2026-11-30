import { type CliContext, print, UsageError } from "../shared/cli/cli-context.ts";
import { git } from "../shared/git/git.ts";
import { findCorrections } from "./retro-corrections.ts";
import { type BlockCost, blockCost } from "./retro-cost.ts";
import { buildDigest } from "./retro-digest.ts";
import { readHistory } from "./retro-history.ts";
import { markStep } from "./retro-mark.ts";
import { escaped, lessonsCovering, readRecords } from "./retro-records.ts";
import { formatReport } from "./retro-report.ts";
import { readSessions } from "./retro-sessions.ts";
import { readShallow } from "./retro-shallow.ts";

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

/** `aidt retro`: the digest of the history and the records, printed or as `--json`. */
async function reportCommand(context: CliContext): Promise<number> {
  const { root, flags } = context;
  let shallow = await readShallow(root);
  if (shallow.shallow && flags.unshallow) {
    await git(root, ["fetch", "--unshallow", "--quiet"]);
    shallow = await readShallow(root);
  }
  const since = flags.since;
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
    ...(since ? { since } : {}),
    shallow,
    corrections,
    lessons: await lessonsCovering(root, corrections),
    records,
    escaped: escaped(records, corrections),
    costs: await costs(root, records),
    minCases: DEFAULTS.minCases,
    digestBudget: DEFAULTS.digestBudget,
  });
  return print(flags.json ? JSON.stringify(digest, null, 2) : formatReport(digest));
}

export async function retroCommand(context: CliContext, rest: string[]): Promise<number> {
  const [action, ...args] = rest;
  if (action === "mark") return markCommand(context, args);
  if (action === undefined) return reportCommand(context);
  throw new UsageError(`Unknown retro action "${action}". Use: aidt retro [mark]`);
}
