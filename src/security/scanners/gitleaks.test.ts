import { describe, expect, it } from "vitest";
import { gitleaksScanner } from "./gitleaks.ts";
import { CTX, golden } from "./testing/golden.ts";

const scanner = gitleaksScanner();
const raw = golden("gitleaks-settings", "gitleaks");
const secret: string = JSON.parse(raw.stdout)[0].Secret;

describe("gitleaks", () => {
  it("reports a recorded secret as critical, without showing it", () => {
    const [leak] = scanner.normalize(raw, CTX);
    expect(leak).toMatchObject({
      scanner: "gitleaks",
      ruleId: "generic-api-key",
      severity: "critical",
      confidence: "medium",
      location: { path: "src/settings.js", startLine: 2, snippet: '  api_key: "REDACTED",' },
    });
    expect(JSON.stringify(leak)).not.toContain(secret);
    expect(scanner.secrets?.(raw)).toEqual([secret]);
  });

  it("gives another secret on an alike line another identity", () => {
    const other = "Zz9".repeat(11);
    const changed = {
      ...raw,
      stdout: raw.stdout.replaceAll(secret, other),
      sources: {
        "src/settings.js": (raw.sources?.["src/settings.js"] ?? "").replace(secret, other),
      },
    };
    expect(scanner.normalize(changed, CTX)[0]?.fingerprint).not.toBe(
      scanner.normalize(raw, CTX)[0]?.fingerprint,
    );
  });

  it("shows nothing of the line when the secret is not on it as written", () => {
    const decoded = { ...raw, stdout: raw.stdout.replaceAll(secret, "not on the line") };
    expect(scanner.normalize(decoded, CTX)[0]?.location.snippet).toBe("REDACTED");
  });

  it("fails on a report it cannot read or a file it cannot open", () => {
    expect(() => scanner.normalize({ ...raw, stdout: "{}" }, CTX)).toThrow("not a list");
    expect(() => scanner.normalize({ ...raw, sources: {} }, CTX)).toThrow("Cannot read");
  });
});
