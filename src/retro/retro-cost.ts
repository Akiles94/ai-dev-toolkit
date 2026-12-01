import type { StepState } from "../shared/task/task-state.ts";
import { RATE_CARD, type RateCard, rateOf } from "./retro-rates.ts";
import type { Session, SessionRecords, Tokens } from "./retro-sessions.ts";

const DAY = 86_400;
const STALE_DAYS = 90;
/** Messages of the block's branch that no step window covers. */
const UNMARKED = "(unmarked)";
const NONE = "No session records for this block: cost and model unknown.";

/** Tokens and cost of one agent on one model, within one block. */
interface CostRow {
  agent: string;
  model: string;
  messages: number;
  tokens: Tokens;
  /** `undefined`: no recorded cost and no rate for the model («unpriced»), never 0. */
  costUSD?: number;
}

export type BlockCost =
  | {
      known: true;
      rows: CostRow[];
      /** Minutes per agent, from its step marks. */
      minutes: Record<string, number>;
      /** `undefined` when a part is unpriced: the total is «incomplete», not a lower number. */
      totalUSD?: number;
      /** What the recorded totals hold that no row explains (messages outside every step). */
      gapUSD: number;
      /** `recorded`: Claude Code's cost split by tokens; `estimated`: the rate card alone. */
      source: "recorded" | "estimated" | "mixed";
      warnings: string[];
    }
  | { known: false; missing: string };

export interface CostOptions {
  branch: string;
  steps: StepState[];
  /** Unix seconds; ends a step left open and dates the rate card. */
  now: number;
  card?: RateCard;
}

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const sum = (t: Tokens) => t.fresh + t.cacheRead + t.cacheWrite + t.output;

/** The rate card's price of some tokens, or `undefined` when the model has no rate. */
function estimate(card: RateCard, model: string, t: Tokens): number | undefined {
  const rate = rateOf(card, model);
  if (!rate) return undefined;
  const [fresh, read, write, output] = rate;
  return (t.fresh * fresh + t.cacheRead * read + t.cacheWrite * write + t.output * output) / 1e6;
}

interface Window {
  agent: string;
  from: number;
  to: number;
}

/** Which agent's window holds a message; messages of the branch outside every window are unmarked. */
function agentAt(windows: Window[], at: number, branch: string | undefined, block: string) {
  const window = windows.find((w) => at >= w.from && at <= w.to);
  if (window) return window.agent;
  return branch === block ? UNMARKED : undefined;
}

/**
 * Each message's share of what Claude Code recorded for its session and model: the recorded cost
 * split by the message's rate-card price (its tokens when the model has no rate). Without a record,
 * the rate card alone. A model switch inside a step is priced message by message (R12).
 */
function shares(session: Session, card: RateCard): (number | undefined)[] {
  const weights = session.messages.map((m) => estimate(card, m.model, m.tokens) ?? sum(m.tokens));
  const recorded = session.cost?.byModel;
  if (!recorded) return session.messages.map((m) => estimate(card, m.model, m.tokens));
  const totals = new Map<string, number>();
  for (const [i, m] of session.messages.entries()) {
    totals.set(m.model, (totals.get(m.model) ?? 0) + (weights[i] ?? 0));
  }
  return session.messages.map((m, i) => {
    const cost = recorded[m.model];
    const total = totals.get(m.model) ?? 0;
    if (cost === undefined) return estimate(card, m.model, m.tokens);
    return total === 0 ? 0 : (cost * (weights[i] ?? 0)) / total;
  });
}

function addTo(rows: Map<string, CostRow>, agent: string, model: string, t: Tokens, usd?: number) {
  const key = `${agent}\u0000${model}`;
  const row = rows.get(key) ?? {
    agent,
    model,
    messages: 0,
    tokens: { fresh: 0, cacheRead: 0, cacheWrite: 0, output: 0 },
  };
  row.messages++;
  row.tokens.fresh += t.fresh;
  row.tokens.cacheRead += t.cacheRead;
  row.tokens.cacheWrite += t.cacheWrite;
  row.tokens.output += t.output;
  const known = rows.has(key) ? row.costUSD : 0;
  if (known === undefined || usd === undefined) delete row.costUSD;
  else row.costUSD = known + usd;
  rows.set(key, row);
}

/** Tokens, cost and time of one block, per agent and model (R9–R12). */
export function blockCost(records: SessionRecords, options: CostOptions): BlockCost {
  if (!records.found) return { known: false, missing: records.missing };
  const card = options.card ?? RATE_CARD;
  const windows = options.steps.map((s) => ({
    agent: s.agent,
    from: seconds(s.startedAt),
    to: s.endedAt ? seconds(s.endedAt) : options.now,
  }));
  const rows = new Map<string, CostRow>();
  const tally = { sessions: 0, recorded: 0, recordedUSD: 0, attributedUSD: 0 };
  for (const session of records.sessions) {
    const parts = shares(session, card);
    let touched = false;
    session.messages.forEach((m, i) => {
      const agent = agentAt(windows, m.at, m.branch, options.branch);
      if (agent === undefined) return;
      touched = true;
      addTo(rows, agent, m.model, m.tokens, parts[i]);
      if (session.cost) tally.attributedUSD += parts[i] ?? 0;
    });
    if (!touched) continue;
    tally.sessions++;
    if (session.cost) {
      tally.recorded++;
      tally.recordedUSD += session.cost.totalUSD;
    }
  }
  // Records exist but none is this block's: unknown, never $0 (R11).
  if (tally.sessions === 0) return { known: false, missing: NONE };
  return summarise([...rows.values()], tally, windows, card, options.now);
}

function sourceOf(tally: {
  sessions: number;
  recorded: number;
}): "recorded" | "estimated" | "mixed" {
  if (tally.recorded === 0) return "estimated";
  return tally.recorded === tally.sessions ? "recorded" : "mixed";
}

function summarise(
  rows: CostRow[],
  tally: { sessions: number; recorded: number; recordedUSD: number; attributedUSD: number },
  windows: Window[],
  card: RateCard,
  now: number,
): BlockCost {
  const minutes: Record<string, number> = {};
  for (const w of windows) minutes[w.agent] = (minutes[w.agent] ?? 0) + (w.to - w.from) / 60;
  const unpriced = rows.filter((r) => r.costUSD === undefined);
  const gapUSD = Math.max(0, tally.recordedUSD - tally.attributedUSD);
  const parts = rows.reduce((total, r) => total + (r.costUSD ?? 0), 0);
  const totalUSD = unpriced.length > 0 ? undefined : parts + gapUSD;
  const source = sourceOf(tally);
  return {
    known: true,
    rows,
    minutes,
    ...(totalUSD === undefined ? {} : { totalUSD }),
    gapUSD,
    source,
    warnings: warningsFor(card, now, unpriced),
  };
}

function warningsFor(card: RateCard, now: number, unpriced: CostRow[]): string[] {
  const warnings: string[] = [];
  const age = Math.floor((now - seconds(card.date)) / DAY);
  if (age > STALE_DAYS) {
    warnings.push(
      `The rate card is from ${card.date}, ${age} days old (over ${STALE_DAYS}): update it or set retro.prices in .aidt/config.json.`,
    );
  }
  for (const model of new Set(unpriced.map((r) => r.model))) {
    warnings.push(
      `No rate for ${model}: its tokens are shown unpriced and the total is incomplete. Add it to retro.prices.`,
    );
  }
  return warnings;
}
