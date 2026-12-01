import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type CliContext, print, UsageError } from "../shared/cli/cli-context.ts";
import { git } from "../shared/git/git.ts";
import { advise } from "./retro-advice.ts";
import { findCorrections } from "./retro-corrections.ts";
import { type BlockCost, blockCost } from "./retro-cost.ts";
import { buildDigest } from "./retro-digest.ts";
import { readHistory } from "./retro-history.ts";
import {
  checkAgents,
  checkLayer,
  draftIssue,
  judge,
  readLayer,
  STAGES,
  select,
} from "./retro-lessons.ts";
import { markStep } from "./retro-mark.ts";
import { RATE_CARD, type RateCard } from "./retro-rates.ts";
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

/** The shipped rate card with the project's `retro.prices` over it. */
const cardOf = ({ prices }: CliContext["config"]["retro"]): RateCard => ({
  date: prices.date ?? RATE_CARD.date,
  source: prices.date ? `${RATE_CARD.source}, retro.prices of ${prices.date}` : RATE_CARD.source,
  rates: { ...RATE_CARD.rates, ...prices.rates },
});

async function costs(context: CliContext, records: Awaited<ReturnType<typeof readRecords>>) {
  const { retro } = context.config;
  const sessions = await readSessions(context.root, retro.sessions ? { dir: retro.sessions } : {});
  const now = Math.floor(Date.now() / 1000);
  const byTask = new Map<string, BlockCost>();
  for (const task of records.tasks) {
    const state = { branch: task.branch, steps: task.steps, now, card: cardOf(retro) };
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
    maxHunks: context.config.retro.maxHunks,
    ...(context.config.retro.releaseTags ? { tagPattern: context.config.retro.releaseTags } : {}),
    config: context.config,
    ...(since ? { since } : {}),
  });
  if (!history.ok) throw new UsageError(history.error);
  const corrections = findCorrections(history.value, {
    recentDays: context.config.retro.recentDays,
  });
  const records = await readRecords(root);
  const digest = buildDigest({
    commits: history.value.commits.length,
    ...(label ? { since: label } : {}),
    shallow,
    corrections,
    lessons: await lessonsCovering(root, corrections),
    records,
    escaped: escaped(records, corrections),
    costs: await costs(context, records),
    minCases: context.config.retro.minCases,
    digestBudget: context.config.retro.digestBudget,
  });
  advise(
    digest,
    records,
    await tiersOf(context),
    tierChanges(store),
    context.config.retro.minCases,
  );
  const { shown, hidden } = withoutRejected(digest.advice ?? [], store);
  if (digest.advice) digest.advice = shown;
  if (hidden.length > 0) digest.rejected = hidden;
  const judged = judge(
    await readLayer(root),
    corrections.candidates,
    store.retros,
    context.config.retro.quietBlocks,
  );
  if (judged.length > 0) digest.lessons = judged;
  return print(flags.json ? JSON.stringify(digest, null, 2) : formatReport(digest));
}

/** `aidt retro lessons <stage> [files…]`: the lessons for that code; `--check` checks the layer. */
async function lessonsCommand(context: CliContext, args: string[]): Promise<number> {
  const layer = await readLayer(context.root);
  if (context.flags.check) {
    const problems = [
      ...checkLayer(layer, context.config.retro.lessonsBudget),
      ...(await checkAgents(context.root)),
    ];
    if (problems.length === 0)
      return print(`Lessons: ${layer.lessons.length}, all complete and within budget.`);
    return print(problems.join("\n")) + 1;
  }
  const [stage, ...files] = args;
  if (!stage || !STAGES.includes(stage)) {
    throw new UsageError(`Use: aidt retro lessons <${STAGES.join("|")}> [files…] or --check`);
  }
  const { loaded, over } = select(layer, stage, files, context.config.retro.lessonsBudget);
  if (loaded.length === 0) return print("No project lessons for this code.");
  const cut = over > 0 ? [`(${over} more did not fit in the lessons budget: tell the user.)`] : [];
  return print([...loaded.map((l) => l.text), ...cut].join("\n\n"));
}

/** Names a general lesson must not hold: the repository's and the people's in its history. */
async function projectNames(root: string): Promise<string[]> {
  const people = await git(root, ["log", "--format=%an%n%cn"]).catch(() => "");
  const remote = await git(root, ["config", "--get", "remote.origin.url"]).catch(() => "");
  const pkg = await readFile(join(root, "package.json"), "utf8").catch(() => "{}");
  const name = String((JSON.parse(pkg) as { name?: string }).name ?? "").replace(/^@[^/]+\//, "");
  const repo = /([^/:]+?)(?:\.git)?\s*$/.exec(remote)?.[1] ?? "";
  return [...new Set([...people.split("\n"), name, repo, root.split(/[\\/]/).at(-1) ?? ""])];
}

/** `aidt retro draft "<lesson>"`: the draft of a toolkit issue, never sent (R23). */
async function draftCommand(context: CliContext, args: string[]): Promise<number> {
  const [lesson] = args;
  if (!lesson) throw new UsageError('Use: aidt retro draft "<lesson>"');
  const draft = draftIssue(lesson, await projectNames(context.root));
  if (draft.ok) return print(draft.value);
  return print(`Not a general lesson yet: ${draft.error.join(", ")}. Rewrite it without them.`) + 1;
}

export async function retroCommand(context: CliContext, rest: string[]): Promise<number> {
  const [action, ...args] = rest;
  if (action === "mark") return markCommand(context, args);
  if (action === "close") return closeCommand(context);
  if (action === "reject") return rejectCommand(context, args);
  if (action === "lessons") return lessonsCommand(context, args);
  if (action === "draft") return draftCommand(context, args);
  if (action === undefined) return reportCommand(context);
  throw new UsageError(
    `Unknown retro action "${action}". Use: aidt retro [mark|close|reject|lessons|draft]`,
  );
}
