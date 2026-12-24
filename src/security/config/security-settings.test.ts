import { describe, expect, it } from "vitest";
import { resolveSettings } from "./security-settings.ts";

const settings = (raw: Record<string, unknown>) => {
  const result = resolveSettings(raw);
  if (!result.ok) throw new Error(result.error.join("; "));
  return result.value;
};
const mistakes = (raw: Record<string, unknown>) => {
  const result = resolveSettings(raw);
  return result.ok ? [] : result.error;
};

describe("security settings", () => {
  it("defaults to the node preset, failing on high, every file but the built ones", () => {
    const defaults = settings({});
    expect(defaults.semgrep.configs).toEqual([
      "p/typescript",
      "p/nodejs",
      "p/owasp-top-ten",
      "p/secrets",
    ]);
    expect(defaults).toMatchObject({
      failOn: "high",
      include: undefined,
      reportDir: ".review",
      baselinePath: ".aidt/security/baseline.json",
      timeoutMs: 300_000,
    });
    expect(defaults.exclude).toContain("**/node_modules/**");
  });

  it("builds each preset on the one before, and an explicit value wins", () => {
    expect(settings({ preset: "next" }).semgrep.configs).toContain("p/react");
    expect(settings({ preset: "next" }).semgrep.configs).toContain("p/nextjs");
    const own = settings({ preset: "next", scanners: { semgrep: { configs: ["rules.yml"] } } });
    expect(own.semgrep.configs).toEqual(["rules.yml"]);
  });

  it("names every mistake, so a typo never becomes a weaker scan", () => {
    expect(
      mistakes({
        failon: "high",
        preset: "vue",
        timeoutMs: 0,
        include: "src",
        scanners: { snyk: {}, trivy: { configs: [] }, gitleaks: true },
      }),
    ).toEqual([
      "security.failon is not a setting",
      "security.preset must be one of node, react, next, none",
      "security.timeoutMs must be a whole number above 0",
      "security.include must be a list of strings",
      "security.scanners.snyk is not a scanner",
      "security.scanners.trivy.configs is not a setting",
      "security.scanners.gitleaks must be an object",
    ]);
  });

  it("keeps the report folder in one form, so it is excluded however it was written", () => {
    expect(settings({ reportDir: "./out/reports/" }).reportDir).toBe("out/reports");
  });

  it("writes only inside the repository", () => {
    for (const reportDir of ["..", "../out", "/tmp/out", ".", ""]) {
      expect(mistakes({ reportDir })).toEqual([
        "security.reportDir must be a path inside the repository",
      ]);
    }
  });
});
