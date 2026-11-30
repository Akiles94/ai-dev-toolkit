import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG } from "../shared/config/config.ts";
import { retroCommand } from "./retro.command.ts";
import { lock, readStore, rejectProposal, tierChanges, withoutRejected } from "./retro-store.ts";
import { fixture } from "./testing/history-repo.ts";

let out = "";
beforeEach(() => {
  out = "";
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    out += String(text);
    return true;
  });
  vi.stubEnv("CLAUDE_CONFIG_DIR", mkdtempSync(join(tmpdir(), "aidt-claude-")));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const retro = (root: string, rest: string[] = []) =>
  retroCommand({ root, config: DEFAULT_CONFIG, flags: {} }, rest);

const advice = (evidence: string[]) => ({
  id: "tier:refiner:efficient",
  agent: "refiner",
  from: "balanced",
  to: "efficient",
  why: "never corrected",
  evidence,
});

describe("retro memory", () => {
  it("R8: only what is new since the last retro; nothing new says so", async () => {
    const f = fixture();
    f.commit(0, "feat: a", { "src/a.ts": "a\n" });
    f.commit(1, "feat: b", { "src/a.ts": "b\n" });
    await retro(f.repo, ["close"]);
    const [closed] = (await readStore(f.repo)).retros;
    out = "";
    await retro(f.repo);
    expect(out.trim()).toBe(`Nothing new since the retro of ${closed?.at.slice(0, 10)}.`);

    for (let day = 2; day < 8; day++) f.commit(day, `feat: c${day}`, { "src/a.ts": `c${day}\n` });
    out = "";
    await retro(f.repo);
    expect(out).toContain(`Retro · 6 commits since the retro of ${closed?.at.slice(0, 10)}`);
    expect(existsSync(join(f.repo, ".aidt/retro/.lock"))).toBe(false);
  });

  it("R22: a rejected proposal is saved with its reason and not proposed again", async () => {
    const { repo } = fixture();
    const evidence = ["t1", "t2", "t3", "t4", "t5"];
    await rejectProposal(repo, {
      id: advice([]).id,
      reason: "too specific",
      at: "2026-11-20T10:00:00Z",
      evidence,
    });
    const store = await readStore(repo);
    expect(withoutRejected([advice(evidence)], store)).toEqual({
      shown: [],
      hidden: [
        { id: "tier:refiner:efficient", reason: "too specific", at: "2026-11-20T10:00:00Z" },
      ],
    });
    // A task the rejection had not seen is new evidence: it is proposed again.
    expect(withoutRejected([advice([...evidence, "t6"])], store).shown).toHaveLength(1);
    await expect(retro(repo, ["reject", "only-an-id"])).rejects.toThrow("aidt retro reject");
  });

  it("dates a tier change at the retro that saw it, and stops a second retro at once", async () => {
    const store = {
      version: 1 as const,
      rejected: [],
      retros: [
        { at: "2026-11-01T00:00:00Z", commit: "a", tiers: { reviewer: "balanced" } },
        { at: "2026-11-20T00:00:00Z", commit: "b", tiers: { reviewer: "max" } },
      ],
    };
    expect(tierChanges(store)).toEqual([
      { agent: "reviewer", from: "balanced", to: "max", at: "2026-11-20T00:00:00Z" },
    ]);
    const { repo } = fixture();
    const unlock = await lock(repo);
    await expect(retro(repo)).rejects.toThrow("Another retro is running");
    await unlock();
  });
});
