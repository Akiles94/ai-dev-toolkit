import { describe, expect, it } from "vitest";
import type { ScannerRun, ScanResult } from "../findings/finding.ts";
import { finding } from "../scanners/testing/fake-scanner.ts";
import { exitCode, failingFindings } from "./gate.ts";

const run = (status: ScannerRun["status"]): ScannerRun => ({
  id: status,
  status,
  findingCount: 0,
  durationMs: 0,
});

const result = (over: Partial<ScanResult>): ScanResult => ({
  findings: [],
  scanners: [run("ok")],
  baseline: { used: false, suppressed: 0 },
  scope: { changedOnly: false, nothingToScan: false },
  startedAt: "",
  durationMs: 0,
  ...over,
});

describe("gate", () => {
  const medium = finding({ severity: "medium" });

  it("exits 0 when nothing reaches the threshold", () => {
    expect(exitCode(result({ findings: [medium] }), "high")).toBe(0);
    expect(exitCode(result({ findings: [finding()] }), "never")).toBe(0);
  });

  it("exits 1 for a finding at or above the threshold", () => {
    expect(exitCode(result({ findings: [medium] }), "medium")).toBe(1);
  });

  it("never counts an accepted finding", () => {
    expect(failingFindings(result({ findings: [finding({ suppressed: true })] }), "low")).toEqual(
      [],
    );
  });

  it("exits 2 when a scanner failed or timed out, even with findings", () => {
    for (const status of ["failed", "timeout"] as const) {
      const partial = result({ findings: [finding()], scanners: [run("ok"), run(status)] });
      expect(exitCode(partial, "high")).toBe(2);
    }
  });

  it("exits 2 when every scanner was skipped, and not when only some were", () => {
    expect(exitCode(result({ scanners: [run("skipped")] }), "high")).toBe(2);
    expect(exitCode(result({ scanners: [run("skipped"), run("ok")] }), "high")).toBe(0);
  });

  it("exits 0 when there was nothing to scan", () => {
    const idle = { changedOnly: true, nothingToScan: true };
    expect(exitCode(result({ scanners: [run("skipped")], scope: idle }), "high")).toBe(0);
  });
});
