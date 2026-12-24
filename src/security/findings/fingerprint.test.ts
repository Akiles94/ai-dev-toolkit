import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeFingerprint, dependencyFingerprint, linesOf, repoPath } from "./fingerprint.ts";

const print = (snippet: string, path = "src/a.ts") => codeFingerprint("s", "r", path, snippet);

describe("fingerprint", () => {
  it("ignores indentation and breaks where there already was a space", () => {
    expect(print("    run(a,\r\n      b);")).toBe(print("run(a, b);"));
  });

  it("changes with the code, the case, the rule and the file", () => {
    const base = print("run(a)");
    expect([print("run(b)"), print("Run(a)"), print("run(a)", "src/b.ts")]).not.toContain(base);
    expect(codeFingerprint("s", "other", "src/a.ts", "run(a)")).not.toBe(base);
  });

  it("does not hide a change of spacing inside the text: nothing but runs is collapsed", () => {
    expect(print("run( a)")).not.toBe(print("run(a)"));
  });

  it("identifies a dependency by advisory and package", () => {
    expect(dependencyFingerprint("trivy", "CVE-1", "a")).toMatch(/^[0-9a-f]{16}$/);
    expect(dependencyFingerprint("trivy", "CVE-1", "a")).not.toBe(
      dependencyFingerprint("trivy", "CVE-1", "b"),
    );
  });

  it("writes paths relative to the repository, with /", () => {
    expect(repoPath("/repo", join("/repo", "src", "a.ts"))).toBe("src/a.ts");
    expect(repoPath("/repo", "./src/a.ts")).toBe("src/a.ts");
  });

  it("takes whole lines", () => {
    expect(linesOf("a\r\nb\r\nc", 2, 3)).toBe("b\nc");
  });
});
