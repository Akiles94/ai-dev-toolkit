import { describe, expect, it } from "vitest";
import { estimateTokens } from "../shared/tokens/tokens.ts";
import { findCorrections } from "./retro-corrections.ts";
import { buildDigest, type DigestInput } from "./retro-digest.ts";
import { readHistory } from "./retro-history.ts";
import { formatReport } from "./retro-report.ts";
import { correction, corrections } from "./testing/corrections.ts";
import { fixture } from "./testing/history-repo.ts";

function input(set: Partial<DigestInput>): DigestInput {
  return {
    commits: 40,
    shallow: { shallow: false },
    corrections: corrections(),
    lessons: [],
    records: { tasks: [], unreadable: [] },
    escaped: [],
    costs: new Map(),
    minCases: 5,
    digestBudget: 8000,
    ...set,
  };
}

describe("buildDigest", () => {
  it('R13: 3 cases under a minimum of 5 say "not enough data" and list the 3', () => {
    const three = corrections(
      correction("aaaaaaa1"),
      correction("bbbbbbb2"),
      correction("ccccccc3"),
    );
    const digest = buildDigest(input({ corrections: three }));
    const noTest = digest.figures.find((f) => f.name === "corrections without a test");
    expect(noTest).toEqual({
      name: "corrections without a test",
      n: 3,
      source: "git history",
      note: "3 cases: not enough data for a trend",
      cases: ["aaaaaaa", "bbbbbbb", "ccccccc"],
    });
    expect(digest.figures.some((f) => f.name === "median age of corrected lines")).toBe(false);
    expect(digest.tasks).toBe("not available");

    const five = corrections(
      ...["1", "2", "3", "4", "5"].map((n) => correction(n, { testTouched: n === "1" })),
    );
    const enough = buildDigest(input({ corrections: five }));
    expect(enough.figures.find((f) => f.name === "corrections without a test")?.value).toBe(
      "4 of 5 (80%)",
    );
  });

  it("R14: digest and report contain no author name or email", async () => {
    const f = fixture();
    f.commit(0, "feat: totals", { "src/a.ts": "one\ntwo\n" });
    f.commit(1, "totals round at the end", { "src/a.ts": "one\nTWO\n" });
    const history = await readHistory(f.repo);
    if (!history.ok) throw new Error(history.error);
    const found = findCorrections(history.value);
    const digest = buildDigest(input({ commits: 2, corrections: found }));
    expect(digest.candidates).toHaveLength(1);
    const out = `${JSON.stringify(digest)}\n${formatReport(digest)}`;
    expect(out).not.toMatch(/Someone|a@example\.com/);
    expect(out).toContain("Under 20 commits");
  });

  it("R30: the digest stays within its budget and counts the rest", () => {
    const many = Array.from({ length: 300 }, (_, i) =>
      correction(
        `c${String(i).padStart(6, "0")}`,
        {},
        Array.from({ length: (i % 7) + 1 }, () => "x"),
      ),
    );
    const digest = buildDigest(input({ corrections: corrections(...many) }));
    expect(estimateTokens(JSON.stringify(digest))).toBeLessThanOrEqual(8000);
    expect(digest.candidates.length).toBeGreaterThan(0);
    expect(digest.candidates.length + digest.more).toBe(300);
    expect(digest.candidates[0]?.lines).toBe(21);
    expect(formatReport(digest)).toContain(`+${digest.more} more, counted only`);
  });

  it("R5: a clone missing only part of its first day says so, not «0 days»", () => {
    const shallow = { shallow: true, oldestAt: Date.UTC(2026, 9, 29) / 1000, missingDays: 0 };
    expect(buildDigest(input({ shallow })).scope.partial).toBe(
      "Partial history: older commits of its first day are missing; every total is since 2026-10-29. Run aidt retro --unshallow to fetch it.",
    );
  });
});
