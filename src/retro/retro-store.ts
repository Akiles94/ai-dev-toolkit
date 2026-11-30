import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { UsageError } from "../shared/cli/cli-context.ts";
import type { TierAdvice, TierChange } from "./retro-advice.ts";

const DIR = ".aidt/retro";

/** One closed retro: when, the commit it reached, and each agent's tier at the time. */
interface Closed {
  at: string;
  commit: string;
  tiers: Record<string, string>;
}

/** A proposal the user said no to, with the evidence it had then (R22). */
interface Rejected {
  id: string;
  reason: string;
  at: string;
  evidence: string[];
}

interface Store {
  version: 1;
  retros: Closed[];
  rejected: Rejected[];
}

const path = (root: string) => join(root, DIR, "state.json");

/** `.aidt/retro/state.json`, or an empty memory when no retro was closed yet. */
export async function readStore(root: string): Promise<Store> {
  const raw = await readFile(path(root), "utf8").catch(() => undefined);
  return raw ? (JSON.parse(raw) as Store) : { version: 1, retros: [], rejected: [] };
}

async function save(root: string, store: Store): Promise<void> {
  await mkdir(join(root, DIR), { recursive: true });
  await writeFile(path(root), `${JSON.stringify(store, null, 2)}\n`);
}

/** `aidt retro close`: the next retro examines only what comes after this commit (R8). */
export async function closeRetro(root: string, closed: Closed): Promise<void> {
  const store = await readStore(root);
  store.retros.push(closed);
  await save(root, store);
}

/** `aidt retro reject`: saved with its reason, not proposed again without new evidence (R22). */
export async function rejectProposal(root: string, rejected: Rejected): Promise<void> {
  const store = await readStore(root);
  store.rejected = [...store.rejected.filter((r) => r.id !== rejected.id), rejected];
  await save(root, store);
}

/** Tier changes between one closed retro and the next, dated at the later one. */
export function tierChanges(store: Store): TierChange[] {
  return store.retros.slice(1).flatMap((now, i) => {
    const before = store.retros[i]?.tiers ?? {};
    return Object.entries(now.tiers)
      .filter(([agent, tier]) => before[agent] !== undefined && before[agent] !== tier)
      .map(([agent, to]) => ({ agent, from: before[agent] ?? "", to, at: now.at }));
  });
}

/** Advice the user rejected stays out unless it brings evidence the rejection had not seen. */
export function withoutRejected(advice: TierAdvice[], store: Store) {
  const shown: TierAdvice[] = [];
  const hidden: { id: string; reason: string; at: string }[] = [];
  for (const a of advice) {
    const no = store.rejected.find((r) => r.id === a.id);
    if (no && a.evidence.every((e) => no.evidence.includes(e))) {
      hidden.push({ id: no.id, reason: no.reason, at: no.at });
    } else shown.push(a);
  }
  return { shown, hidden };
}

/** Holds `.aidt/retro/.lock` while a retro runs: a second one at the same time stops (edge case). */
export async function lock(root: string): Promise<() => Promise<void>> {
  await mkdir(join(root, DIR), { recursive: true });
  const file = join(root, DIR, ".lock");
  try {
    await (await open(file, "wx")).close();
  } catch {
    throw new UsageError(
      `Another retro is running on this project (${DIR}/.lock). If none is, delete it.`,
    );
  }
  return () => rm(file, { force: true });
}
