import { describe, expect, it } from "vitest";
import { semgrepScanner } from "./semgrep.ts";
import { CTX, golden } from "./testing/golden.ts";

const { normalize } = semgrepScanner([], []);
const read = (name: string) => normalize(golden(name, "semgrep"), CTX);

/** The recorded report with one result changed, to cover what the recording does not have. */
function changed(edit: (result: { check_id: string; extra: Record<string, unknown> }) => void) {
  const raw = golden("semgrep-app", "semgrep");
  const report = JSON.parse(raw.stdout);
  edit(report.results[0]);
  return normalize({ ...raw, stdout: JSON.stringify(report) }, CTX)[0];
}

describe("semgrep", () => {
  it("normalises a recorded report, reading the code Semgrep Community leaves out", () => {
    const [, evaluation] = read("semgrep-app");
    expect(evaluation).toMatchObject({
      scanner: "semgrep",
      ruleId: "eval-detected",
      description: "eval on req.query.expr runs arbitrary code",
      severity: "high",
      originalSeverity: "ERROR",
      confidence: "medium",
      location: { path: "src/app.js", startLine: 5, snippet: "  return eval(req.query.expr);" },
      cwe: ["CWE-95"],
      owasp: ["A03:2021"],
    });
  });

  it("keeps every identity after a reformat: indentation, line breaks, lines added above", () => {
    const before = read("semgrep-app");
    const after = read("semgrep-app-reformatted");
    expect(after.map((f) => f.fingerprint)).toEqual(before.map((f) => f.fingerprint));
    expect(after.map((f) => f.location.startLine)).not.toEqual(
      before.map((f) => f.location.startLine),
    );
    expect(new Set(before.map((f) => f.fingerprint)).size).toBe(3);
  });

  it("says which files it could not analyse, although it succeeded", () => {
    const raw = golden("semgrep-app", "semgrep");
    const note = semgrepScanner([], []).note;
    expect(note?.(raw)).toBeUndefined();
    const errors = ["a.js", "a.js", "b.js", "c.js", "d.js"].map((path) => ({ path }));
    const stdout = JSON.stringify({ results: [], errors });
    expect(note?.({ ...raw, stdout })).toBe("4 file(s) not fully analysed: a.js, b.js, c.js…");
  });

  it("never quotes the code of a rule about secrets", () => {
    const secret = changed((result) => {
      result.check_id = "generic.secrets.security.detected-api-key";
    });
    expect(secret?.location.snippet).toBeUndefined();
    const hardcoded = changed((result) => {
      result.extra.metadata = { cwe: ["CWE-798: Use of Hard-coded Credentials"] };
    });
    expect(hardcoded?.location.snippet).toBeUndefined();
  });

  it("fails rather than guess: a report it cannot read, or a file it cannot open", () => {
    const raw = golden("semgrep-app", "semgrep");
    expect(() => normalize({ ...raw, stdout: "oops" }, CTX)).toThrow("JSON report");
    expect(() => normalize({ ...raw, stdout: "{}" }, CTX)).toThrow("results");
    expect(() => normalize({ ...raw, sources: {} }, CTX)).toThrow("Cannot read src/app.js");
  });
});
