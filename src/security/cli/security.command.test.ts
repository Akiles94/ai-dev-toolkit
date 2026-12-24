import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../shared/config/config.ts";
import { featureRepo } from "../../shared/testing/temp-repo.ts";
import type { RegisteredScanner } from "../scanners/registry.ts";
import { fakeScanner, finding } from "../scanners/testing/fake-scanner.ts";
import { securityCommand } from "./security.command.ts";

async function run(root: string, scanners: RegisteredScanner[], flags = {}) {
  const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  const context = { root, config: await loadConfig(root), flags };
  const code = await securityCommand(context, "scan", scanners);
  const printed = out.mock.calls.map((c) => String(c[0])).join("");
  out.mockRestore();
  return { code, out: printed };
}

const found = () => [fakeScanner("semgrep", { findings: [finding()] })];
const broken = () => fakeScanner("trivy", { result: { exitCode: 1 } });
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

describe("aidt security scan", () => {
  afterEach(() => vi.restoreAllMocks());

  it("exits 1 on a new finding and writes both reports, kept out of git", async () => {
    const root = featureRepo();
    const { code, out } = await run(root, found());
    expect(code).toBe(1);
    expect(out).toContain("high     app.ts:1  rule");
    expect(out).toContain("Gate: failed");
    expect(read(root, ".review/security.md")).toContain("New findings: 1");
    expect(JSON.parse(read(root, ".review/security.sarif")).version).toBe("2.1.0");
    expect(read(root, ".review/.gitignore")).toContain("*");
  });

  it("--update-baseline accepts them and exits 0; the next scan passes", async () => {
    const root = featureRepo();
    const update = await run(root, found(), { "update-baseline": true });
    expect(update.code).toBe(0);
    expect(update.out).toContain("1 accepted (added 1, resolved: 0)");
    const next = await run(root, found());
    expect(next.code).toBe(0);
    expect(next.out).toContain("0 new finding(s), 1 accepted");
    const fixed = await run(root, [fakeScanner("semgrep")], { "update-baseline": true });
    expect(fixed.out).toContain("0 accepted (added 0, resolved: 1)");
  });

  it("exits 2 when the scan is not complete, keeping what it could not check", async () => {
    const root = featureRepo();
    expect((await run(root, [...found(), broken()])).code).toBe(2);
    const update = await run(root, [...found(), broken()], { "update-baseline": true });
    expect(update.code).toBe(2);
    expect(update.out).toContain("not reliable");
  });

  it("writes no baseline when no scanner ran", async () => {
    const root = featureRepo();
    const { code } = await run(root, [broken()], { "update-baseline": true });
    expect(code).toBe(2);
    expect(existsSync(join(root, ".aidt/security/baseline.json"))).toBe(false);
  });

  it("refuses options that do not go together, and unknown actions", async () => {
    const root = featureRepo();
    const both = { "changed-only": true, "update-baseline": true };
    await expect(run(root, found(), both)).rejects.toThrow("whole project");
    await expect(run(root, found(), { base: "main" })).rejects.toThrow("--changed-only");
    const context = { root, config: await loadConfig(root), flags: {} };
    await expect(securityCommand(context, "fix")).rejects.toThrow("Unknown security action");
  });
});
