import { describe, expect, it } from "vitest";
import type { ScanResult } from "../findings/finding.ts";
import { finding } from "../scanners/testing/fake-scanner.ts";
import { toMarkdown } from "./markdown.ts";

const result = (over: Partial<ScanResult>): ScanResult => ({
  findings: [],
  scanners: [{ id: "semgrep", status: "ok", version: "1.0.0", findingCount: 0, durationMs: 0 }],
  baseline: { used: false, suppressed: 0 },
  scope: { changedOnly: false, nothingToScan: false },
  startedAt: "",
  durationMs: 2000,
  ...over,
});

describe("Markdown report", () => {
  it("heads with the counts, what ran and what did not", () => {
    const report = toMarkdown(
      result({
        baseline: { used: true, suppressed: 1 },
        findings: [finding(), finding({ suppressed: true, ruleId: "accepted" })],
        scanners: [
          { id: "trivy", status: "skipped", findingCount: 0, durationMs: 0, message: "install" },
        ],
        scope: { changedOnly: true, base: "origin/main", nothingToScan: false },
      }),
    );
    expect(report).toContain("New findings: 1 (0 critical, 1 high, 0 medium, 0 low, 0 info)");
    expect(report).toContain("Accepted in the baseline: 1");
    expect(report).toContain("Scope: files changed since origin/main");
    expect(report).toContain("<summary>Scanners that did not complete (1)</summary>");
    expect(report).toContain("- **trivy** skipped: install");
    expect(report).not.toContain("accepted ·");
  });

  it("shows at most 5 lines of code, in a block the code cannot close", () => {
    const snippet = ["```", "2", "3", "4", "5", "6"].join("\n");
    const report = toMarkdown(
      result({ findings: [finding({ location: { path: "a|b.ts", startLine: 1, snippet } })] }),
    );
    expect(report).toContain("````\n```\n2\n3\n4\n5\n…\n````");
    expect(report).toContain("a\\|b.ts:1");
  });

  it("lists dependencies by package, after the code, so they cannot crowd it out", () => {
    const vulnerable = Array.from({ length: 60 }, (_, i) =>
      finding({
        scanner: "trivy",
        ruleId: `CVE-${i}`,
        severity: "critical",
        path: "package-lock.json",
        package: { name: "lodash", version: "1.0.0", ...(i > 0 && { fixedIn: "2.0.0" }) },
      }),
    );
    const report = toMarkdown(
      result({ findings: [...vulnerable, finding({ ruleId: "open-redirect", severity: "low" })] }),
    );
    expect(report.indexOf("open-redirect")).toBeLessThan(report.indexOf("## Dependencies"));
    expect(report).toContain("60 advisories in 1 package(s).");
    expect(report).toContain(
      "| critical | lodash | 1.0.0 | CVE-0 (no fix); CVE-1 (fixed in 2.0.0)",
    );
    expect(report).toContain("+50 more | package-lock.json:1 |");
    expect(report.match(/^### /gm)).toHaveLength(1);
  });

  it("stops at 50 packages and says how many are left", () => {
    const many = Array.from({ length: 52 }, (_, i) =>
      finding({ ruleId: `CVE-${i}`, package: { name: `p${i}`, version: "1.0.0" } }),
    );
    const report = toMarkdown(result({ findings: many }));
    expect(report).toContain("…and 2 more package(s), see security.sarif");
    expect(report).not.toContain("## Code and secrets");
  });

  it("stops at 50 findings and says how many are left", () => {
    const many = Array.from({ length: 53 }, (_, i) => finding({ ruleId: `r${i}` }));
    const report = toMarkdown(result({ findings: many }));
    expect(report.match(/^### /gm)).toHaveLength(50);
    expect(report).toContain("…and 3 more, see security.sarif");
  });
});
