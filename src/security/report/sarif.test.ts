import { readFileSync } from "node:fs";
import Ajv from "ajv-draft-04";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import type { ScanResult } from "../findings/finding.ts";
import { gitleaksScanner } from "../scanners/gitleaks.ts";
import { semgrepScanner } from "../scanners/semgrep.ts";
import { CTX, golden } from "../scanners/testing/golden.ts";
import { trivyScanner } from "../scanners/trivy.ts";
import { toSarif } from "./sarif.ts";

// The official OASIS schema of SARIF 2.1.0.
const schema = JSON.parse(
  readFileSync(new URL("./testing/sarif-schema-2.1.0.json", import.meta.url), "utf8"),
);

function problems(log: unknown) {
  const ajv = new Ajv.default({ strict: false, allErrors: true });
  addFormats.default(ajv);
  const valid = ajv.compile(schema);
  return valid(log) ? [] : valid.errors;
}

const findings = [
  ...semgrepScanner([], []).normalize(golden("semgrep-app", "semgrep"), CTX),
  ...trivyScanner().normalize(golden("trivy-lockfile", "trivy"), CTX),
  ...gitleaksScanner().normalize(golden("gitleaks-settings", "gitleaks"), CTX),
];

const result: ScanResult = {
  findings: findings.map((f, i) =>
    i === 0 ? { ...f, suppressed: true, justification: "accepted" } : f,
  ),
  scanners: [
    { id: "semgrep", status: "ok", version: "1.190.0", findingCount: 3, durationMs: 1 },
    { id: "trivy", status: "ok", findingCount: 2, durationMs: 1 },
    { id: "gitleaks", status: "ok", findingCount: 1, durationMs: 1 },
    { id: "other", status: "failed", findingCount: 0, durationMs: 1 },
  ],
  baseline: { used: true, suppressed: 1 },
  scope: { changedOnly: false, nothingToScan: false },
  startedAt: "2026-01-01T00:00:00.000Z",
  durationMs: 1,
};

describe("SARIF", () => {
  const log = toSarif(result, CTX);
  // biome-ignore lint/suspicious/noExplicitAny: the log is read the way a consumer would.
  const runs = log.runs as any[];

  it("is valid against the SARIF 2.1.0 schema, with several scanners", () => {
    expect(problems(log)).toEqual([]);
    expect(problems(toSarif({ ...result, scanners: [] }, CTX))).toEqual([]);
  });

  it("has one run per scanner that completed, so a failed one closes no alert", () => {
    expect(runs.map((r) => r.tool.driver.name)).toEqual(["Semgrep", "Trivy", "Gitleaks"]);
    expect(runs[0].tool.driver.version).toBe("1.190.0");
    expect(runs[0].tool.driver.rules.map((r: { id: string }) => r.id)).toEqual([
      "command-injection",
      "eval-detected",
    ]);
  });

  it("carries the fingerprint, the level, the place and the accepted ones as suppressed", () => {
    const [accepted, second] = runs[0].results;
    expect(accepted.suppressions).toEqual([{ kind: "external", justification: "accepted" }]);
    expect(second).toMatchObject({
      level: "error",
      ruleIndex: 1,
      partialFingerprints: { aidtFingerprint: findings[1]?.fingerprint },
    });
    expect(second.suppressions).toBeUndefined();
    expect(second.locations[0].physicalLocation.artifactLocation.uri).toBe("src/app.js");
  });
});
