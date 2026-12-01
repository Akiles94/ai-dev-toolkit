import { describe, expect, it } from "vitest";
import { type BlockCost, blockCost } from "./retro-cost.ts";
import { RATE_CARD, type RateCard, rateOf } from "./retro-rates.ts";
import type { Session, SessionRecords } from "./retro-sessions.ts";

const t = (hh: number, mm: number) => Date.UTC(2026, 10, 20, hh, mm) / 1000;
const iso = (hh: number, mm: number) => new Date(t(hh, mm) * 1000).toISOString();
const NOW = t(18, 0);
const CARD: RateCard = {
  date: "2026-11-01",
  source: "test",
  rates: { "model-a": [1, 0.1, 1.25, 5], "model-b": [10, 1, 12.5, 50] },
};

/** A message of 1M fresh tokens: $1 on model-a, $10 on model-b by the card. */
const msg = (at: number, model: string, branch = "feat/x") => ({
  at,
  model,
  branch,
  sidechain: false,
  tokens: { fresh: 1_000_000, cacheRead: 0, cacheWrite: 0, output: 0 },
});

const records = (...sessions: Session[]): SessionRecords => ({
  found: true,
  folders: ["f"],
  sessions,
  unreadable: 0,
});

const STEPS = [
  { agent: "refiner", startedAt: iso(14, 0), endedAt: iso(14, 5) },
  { agent: "builder", startedAt: iso(14, 5), endedAt: iso(14, 40) },
];

function known(cost: BlockCost) {
  if (!cost.known) throw new Error(cost.missing);
  return cost;
}

describe("blockCost", () => {
  it("R9: tokens, cost and time per block, agent and model", () => {
    const session = { id: "s1", messages: [msg(t(14, 1), "model-a"), msg(t(14, 20), "model-b")] };
    const cost = known(
      blockCost(records(session), { branch: "feat/x", steps: STEPS, now: NOW, card: CARD }),
    );
    expect(cost.rows.map((r) => [r.agent, r.model, r.messages, r.tokens.fresh, r.costUSD])).toEqual(
      [
        ["refiner", "model-a", 1, 1_000_000, 1],
        ["builder", "model-b", 1, 1_000_000, 10],
      ],
    );
    expect(cost.minutes).toEqual({ refiner: 5, builder: 35 });
    expect(cost.source).toBe("estimated");
    expect(cost.totalUSD).toBe(11);
  });

  it("R10: totals are the recorded cost; unpriced shows tokens; an old rate card warns", () => {
    // Claude Code recorded $1.91 over two models: the split follows the card's weights.
    const recorded: Session = {
      id: "s1",
      messages: [msg(t(14, 1), "model-a"), msg(t(14, 2), "model-a"), msg(t(14, 20), "model-b")],
      cost: { totalUSD: 1.91, byModel: { "model-a": 0.41, "model-b": 1.5 } },
    };
    const exact = known(
      blockCost(records(recorded), { branch: "feat/x", steps: STEPS, now: NOW, card: CARD }),
    );
    expect(exact.source).toBe("recorded");
    expect(exact.totalUSD).toBeCloseTo(1.91);
    expect(exact.rows.map((r) => [r.agent, r.costUSD])).toEqual([
      ["refiner", 0.41],
      ["builder", 1.5],
    ]);
    expect(exact.gapUSD).toBeCloseTo(0);

    // Part of the session is on another branch, outside every step: the gap shows it.
    const wider: Session = {
      ...recorded,
      messages: [...recorded.messages, msg(t(16, 0), "model-a", "main")],
    };
    const gap = known(
      blockCost(records(wider), { branch: "feat/x", steps: STEPS, now: NOW, card: CARD }),
    );
    expect(gap.gapUSD).toBeCloseTo(0.41 / 3);
    expect(gap.totalUSD).toBeCloseTo(1.91);

    // No record and no rate: its tokens appear, unpriced, and the total is incomplete.
    const unknown = { id: "s2", messages: [msg(t(14, 1), "model-new")] };
    const old = { ...CARD, date: "2026-07-03" };
    const cost = known(
      blockCost(records(unknown), { branch: "feat/x", steps: STEPS, now: NOW, card: old }),
    );
    expect(cost.rows[0]?.tokens.fresh).toBe(1_000_000);
    expect(cost.rows[0]).not.toHaveProperty("costUSD");
    expect(cost.totalUSD).toBeUndefined();
    expect(cost.warnings).toEqual([
      expect.stringMatching(/2026-07-03, 140 days old .*retro\.prices/),
      expect.stringContaining("No rate for model-new"),
    ]);
  });

  it("R12: a model switch inside a step is priced message by message", () => {
    const at = (i: number) => t(14, 6) + i * 30;
    const messages = [
      ...Array.from({ length: 40 }, (_, i) => msg(at(i), "model-a")),
      ...Array.from({ length: 9 }, (_, i) => msg(at(40 + i), "model-b")),
    ];
    const cost = known(
      blockCost(records({ id: "s1", messages }), {
        branch: "feat/x",
        steps: STEPS,
        now: NOW,
        card: CARD,
      }),
    );
    expect(cost.rows.map((r) => [r.agent, r.model, r.messages, r.costUSD])).toEqual([
      ["builder", "model-a", 40, 40],
      ["builder", "model-b", 9, 90],
    ]);
  });

  it("leaves other branches out, marks the block's unmarked messages, and says what is missing", () => {
    const session = {
      id: "s1",
      messages: [msg(t(9, 0), "model-a"), msg(t(9, 1), "model-a", "main")],
    };
    const cost = known(
      blockCost(records(session), { branch: "feat/x", steps: [], now: NOW, card: CARD }),
    );
    expect(cost.rows.map((r) => r.agent)).toEqual(["(unmarked)"]);
    const elsewhere = blockCost(
      records({ id: "s2", messages: [msg(t(9, 0), "model-a", "main")] }),
      {
        branch: "feat/x",
        steps: [],
        now: NOW,
        card: CARD,
      },
    );
    expect(elsewhere).toEqual({
      known: false,
      missing: "No session records for this block: cost and model unknown.",
    });
    const none = blockCost(
      { found: false, missing: "No records" },
      { branch: "x", steps: [], now: NOW },
    );
    expect(none).toEqual({ known: false, missing: "No records" });
  });

  it("matches a dated model id to its rate and dates the shipped card", () => {
    expect(rateOf(RATE_CARD, "claude-opus-5-5-20261101")).toEqual(
      RATE_CARD.rates["claude-opus-5-5"],
    );
    expect(rateOf(RATE_CARD, "claude-opus-5")).toEqual(RATE_CARD.rates["claude-opus-5"]);
    expect(rateOf(RATE_CARD, "other")).toBeUndefined();
    expect(RATE_CARD.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
