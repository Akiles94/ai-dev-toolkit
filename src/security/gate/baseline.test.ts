import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ScannerRun } from "../findings/finding.ts";
import { finding } from "../scanners/testing/fake-scanner.ts";
import { applyBaseline, readBaseline, updateBaseline, writeBaseline } from "./baseline.ts";

const ran = (id: string, status: ScannerRun["status"] = "ok"): ScannerRun => ({
  id,
  status,
  findingCount: 0,
  durationMs: 0,
});

const old = finding({ ruleId: "old" });
const gone = finding({ ruleId: "gone" });
const first = updateBaseline([old, gone], [ran("semgrep")], undefined, "2026-01-01").baseline;

describe("baseline", () => {
  it("suppresses what it accepts, and a new finding in the same file is not accepted", () => {
    const fresh = finding({ ruleId: "new" });
    const [kept, other] = applyBaseline([old, fresh], first);
    expect(kept?.suppressed).toBe(true);
    expect(other?.suppressed).toBeUndefined();
  });

  it("removes what is fixed, counts it, and keeps the notes people wrote", () => {
    const entry = first.findings[old.fingerprint];
    if (entry) entry.note = "input is a constant";
    const next = updateBaseline([old], [ran("semgrep")], first, "2026-02-01");
    expect(next).toMatchObject({ added: 0, resolved: 1, kept: 0 });
    expect(Object.keys(next.baseline.findings)).toEqual([old.fingerprint]);
    expect(next.baseline.findings[old.fingerprint]?.note).toBe("input is a constant");
    expect(next.baseline).toMatchObject({ createdAt: "2026-01-01", updatedAt: "2026-02-01" });
    expect(applyBaseline([old], next.baseline)[0]?.justification).toBe("input is a constant");
  });

  it("keeps the entries of a scanner that did not run: nothing says they are fixed", () => {
    for (const status of ["skipped", "failed", "timeout"] as const) {
      const next = updateBaseline([], [ran("semgrep", status)], first, "2026-02-01");
      expect(next).toMatchObject({ resolved: 0, kept: 2 });
      expect(next.baseline.findings).toEqual(first.findings);
    }
  });

  it("round-trips through the file, and refuses one it cannot trust", async () => {
    const root = mkdtempSync(join(tmpdir(), "aidt-"));
    expect(await readBaseline(root, "deep/baseline.json")).toBeUndefined();
    await writeBaseline(root, "deep/baseline.json", first);
    expect(await readBaseline(root, "deep/baseline.json")).toEqual(first);
    writeFileSync(join(root, "bad.json"), "{");
    await expect(readBaseline(root, "bad.json")).rejects.toThrow("not valid JSON");
    writeFileSync(join(root, "bad.json"), '{"version":2,"findings":{}}');
    await expect(readBaseline(root, "bad.json")).rejects.toThrow("version 1");
    await expect(readBaseline(root, "deep")).rejects.toThrow("Cannot read");
  });
});
