import { describe, expect, it } from "vitest";
import { findCorrections } from "./retro-corrections.ts";
import { type History, readHistory } from "./retro-history.ts";
import { fixture, run } from "./testing/history-repo.ts";

async function read(f: ReturnType<typeof fixture>): Promise<History> {
  const result = await readHistory(f.repo);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

const lines = (...n: string[]) => `${n.join("\n")}\n`;

describe("findCorrections", () => {
  it('R2: a commit without "fix" that rewrites yesterday\'s lines is a candidate', async () => {
    const f = fixture();
    f.commit(0, "feat: reminders", { "a.ts": lines("send", "once", "tapped") });
    const c2 = f.commit(1, "reminders only go out once", {
      "a.ts": lines("send", "ONCE", "tapped"),
    });
    f.commit(40, "feat: unrelated", { "b.ts": lines("x") });
    const old = f.commit(41, "fix: rewrite old lines", {
      "a.ts": lines("send", "ONCE!", "tapped"),
    });
    const c5 = f.commit(60, "tidy", { "a.ts": lines("send", "ONCE!", "TAPPED") });

    const found = findCorrections(await read(f));
    const shas = found.candidates.map((c) => c.sha);
    expect(shas).toContain(c2);
    expect(found.candidates.find((c) => c.sha === c2)?.hint).toBe(false);
    // Lines 40 days old are not recent and no release exists: not a candidate, even if it says fix.
    expect(shas).not.toContain(old);
    expect(shas).not.toContain(c5);
    expect(found.releases).toBe(false);
  });

  it("R3: age, test touched, chain and released", async () => {
    const f = fixture();
    const c1 = f.commit(0, "feat: start", { "a.ts": lines("v1") });
    const c2 = f.commit(1, "fix: one", { "a.ts": lines("v2"), "a.test.ts": lines("t") });
    const c3 = f.commit(2, "fix: two", { "a.ts": lines("v3") });
    const c4 = f.commit(5, "fix: three", { "a.ts": lines("v4") });
    const release = f.commit(6, "chore: release", { "package.json": lines("{}") });
    run(f.repo, ["tag", "v1.0.0", release]);
    const c6 = f.commit(7, "fix: four", { "a.ts": lines("v5") });
    f.commit(8, "fix: five", { "a.ts": lines("v6") });

    const found = findCorrections(await read(f));
    const by = (sha: string) => found.candidates.find((c) => c.sha === sha);
    expect(by(c1)).toBeUndefined();
    expect(by(c2)).toMatchObject({ ageDays: 1, testTouched: true, released: false, chain: 1 });
    expect(by(c3)).toMatchObject({ ageDays: 1, testTouched: false, chain: 2 });
    expect(by(c4)).toMatchObject({ ageDays: 3, released: false, chain: 3 });
    // c6 rewrote lines that a release already carried.
    expect(by(c6)).toMatchObject({ ageDays: 2, released: true, chain: 4 });
    expect(found.releases).toBe(true);
    expect(found.chains).toHaveLength(1);
    expect(found.chains[0]).toHaveLength(5);
    expect(found.chains[0]?.slice(0, 4)).toEqual([c2, c3, c4, c6]);
    // No author name or email appears in any value.
    expect(JSON.stringify(found)).not.toMatch(/Someone|example\.com/);
  });

  it("R3: a chain links one fix to another, not the commits that build a block", async () => {
    const f = fixture();
    f.commit(0, "feat: start", { "a.ts": lines("v1") });
    const more = f.commit(0, "feat: more", { "a.ts": lines("v2") });
    const fix1 = f.commit(0, "fix: v2 was wrong", { "a.ts": lines("v3") });
    const fix2 = f.commit(0, "fix: v3 too", { "a.ts": lines("v4") });

    const found = findCorrections(await read(f));
    const chain = (sha: string) => found.candidates.find((c) => c.sha === sha)?.chain;
    expect([chain(more), chain(fix1), chain(fix2)]).toEqual([1, 1, 2]);
    expect(found.chains).toEqual([[fix1, fix2]]);
  });

  it("R4: a commit that only adds lines is counted as not traceable", async () => {
    const f = fixture();
    f.commit(0, "feat: start", { "a.ts": lines("one") });
    const added = f.commit(1, "fix: stop quietly", { "a.ts": lines("one", "two") });
    const rewrite = f.commit(2, "fix: change two", { "a.ts": lines("one", "TWO") });
    const prompt = f.commit(3, "fix(builder): allow the test scripts", {
      "builder.md": lines("x"),
    });

    const found = findCorrections(await read(f));
    // Only Markdown changed: no production line to trace, but counted, never dropped.
    expect(found.notTraceable.map((c) => c.sha)).toEqual([added, prompt]);
    expect(found.candidates.map((c) => c.sha)).toEqual([rewrite]);
  });
});
