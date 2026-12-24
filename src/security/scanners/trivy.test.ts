import { describe, expect, it } from "vitest";
import { CTX, golden } from "./testing/golden.ts";
import { trivyScanner } from "./trivy.ts";

const { normalize } = trivyScanner();

describe("trivy", () => {
  it("normalises a recorded report, with the package and where the lockfile declares it", () => {
    const [lodash] = normalize(golden("trivy-lockfile", "trivy"), CTX);
    expect(lodash).toMatchObject({
      scanner: "trivy",
      ruleId: "CVE-2020-8203",
      severity: "high",
      confidence: "high",
      location: { path: "package-lock.json", startLine: 15, endLine: 20 },
      cwe: ["CWE-770", "CWE-1321"],
      package: { name: "lodash", version: "4.17.15", fixedIn: "4.17.19" },
      remediation: "Upgrade lodash: 4.17.15 is installed, fixed in 4.17.19.",
    });
    expect(lodash?.references).toHaveLength(5);
  });

  it("has no findings when there is nothing to report, and refuses another schema", () => {
    const raw = golden("trivy-lockfile", "trivy");
    expect(normalize({ ...raw, stdout: '{"SchemaVersion":2}' }, CTX)).toEqual([]);
    expect(() => normalize({ ...raw, stdout: '{"SchemaVersion":3}' }, CTX)).toThrow("schema");
  });
});
