import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Flags } from "../shared/cli/cli-context.ts";
import { DEFAULT_CONFIG } from "../shared/config/config.ts";
import { retroCommand } from "./retro.command.ts";
import { fixture, run } from "./testing/history-repo.ts";

let out = "";
beforeEach(() => {
  out = "";
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    out += String(text);
    return true;
  });
  // Never the machine's own Claude Code records.
  vi.stubEnv("CLAUDE_CONFIG_DIR", mkdtempSync(join(tmpdir(), "aidt-claude-")));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const retro = (root: string, rest: string[] = [], flags: Flags = {}) =>
  retroCommand({ root, config: DEFAULT_CONFIG, flags }, rest);

describe("aidt retro", () => {
  it("R1: a repository with only git history gets a report", async () => {
    const f = fixture();
    f.commit(0, "feat: reminders", { "src/a.ts": "send\nonce\n" });
    f.commit(1, "reminders go out once", { "src/a.ts": "send\nONCE\n" });
    expect(await retro(f.repo)).toBe(0);
    expect(out).toContain("Retro · 2 commits");
    expect(out).toMatch(/reminders go out once · 1 lines, 1 days old · no test/);
    expect(out).toContain("Workflow records: none in this project");
    expect(out).not.toMatch(/error/i);

    out = "";
    expect(await retro(f.repo, [], { json: true })).toBe(0);
    expect(JSON.parse(out).tasks).toBe("not available");
  });

  it("R5: --unshallow fetches; without it nothing is fetched", async () => {
    const f = fixture();
    f.commit(0, "feat: a", { "src/a.ts": "a\n" });
    f.commit(6, "feat: b", { "src/a.ts": "b\n" });
    const clone = join(mkdtempSync(join(tmpdir(), "aidt-clone-")), "work");
    run(f.repo, ["clone", "-q", "--depth", "1", `file://${f.repo}`, clone]);

    await retro(clone);
    expect(out).toContain("Partial history: the first 6 days are missing");
    expect(run(clone, ["rev-parse", "--is-shallow-repository"]).trim()).toBe("true");

    out = "";
    await retro(clone, [], { unshallow: true });
    expect(out).not.toContain("Partial history");
    expect(run(clone, ["rev-parse", "--is-shallow-repository"]).trim()).toBe("false");
  });

  it("marks a step on the current branch, and refuses an unknown action", async () => {
    const f = fixture();
    f.commit(0, "feat: a", { "src/a.ts": "a\n" });
    expect(await retro(f.repo, ["mark", "start", "builder"])).toBe(1);
    expect(out).toContain("No task state for main");
    await expect(retro(f.repo, ["mark"])).rejects.toThrow("aidt retro mark start|end");
    await expect(retro(f.repo, ["nope"])).rejects.toThrow('Unknown retro action "nope"');
  });
});
