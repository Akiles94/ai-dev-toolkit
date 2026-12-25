import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitAll, featureRepo, git, write } from "../../shared/testing/temp-repo.ts";
import { resolveSettings } from "../config/security-settings.ts";
import { registeredScanners } from "../scanners/registry.ts";
import type { ScanOptions } from "../scanners/scanner.port.ts";
import { fakeScanner, finding } from "../scanners/testing/fake-scanner.ts";
import { isSelected, matchesAny } from "./file-filter.ts";
import { scan, settingsOf } from "./scan.ts";

const lodash = finding({
  scanner: "trivy",
  ruleId: "CVE-1",
  path: "package-lock.json",
  package: { name: "lodash", version: "1.0.0" },
});

/** A feature branch that changed `new.ts`, deleted `app.ts` and left `old.ts` alone. */
function changedRepo(): string {
  const repo = featureRepo();
  write(repo, { "old.ts": "old\n", "package-lock.json": "{}\n" });
  commitAll(repo, "old");
  git(repo, "branch", "-f", "main");
  rmSync(join(repo, "app.ts"));
  write(repo, { "new.ts": "new\n" });
  commitAll(repo, "change");
  return repo;
}

describe("file filter", () => {
  it("sees dot files and folders, which a plain glob skips", () => {
    expect(matchesAny(".env", ["**/*"])).toBe(true);
    expect(matchesAny("node_modules/.pnpm/a.js", ["**/node_modules/**"])).toBe(true);
    expect(isSelected(".github/a.yml", undefined, [])).toBe(true);
    expect(isSelected("a.ts", ["src/**"], [])).toBe(false);
  });
});

describe("scan", () => {
  it("counts only the project's own, not excluded files; a lockfile needs no include", async () => {
    const repo = featureRepo();
    mkdirSync(join(repo, "dist"));
    mkdirSync(join(repo, ".review"));
    write(repo, {
      ".env": "x\n",
      ".gitignore": "secret.env\n",
      "secret.env": "x\n",
      "dist/out.js": "x\n",
      ".review/security.md": "x\n",
      "package-lock.json": "{}\n",
    });
    const paths = [".env", "app.ts", "secret.env", "dist/out.js", ".review/security.md"];
    const semgrep = fakeScanner("semgrep", { findings: paths.map((path) => finding({ path })) });
    const trivy = fakeScanner("trivy", { findings: [lodash], wholeProject: true });
    const all = await scan({ root: repo, scanners: [semgrep, trivy] });
    expect(all.findings.map((f) => f.location.path).sort()).toEqual([
      ".env",
      "app.ts",
      "package-lock.json",
    ]);
    const narrow = await scan({
      root: repo,
      config: { include: ["*.ts"] },
      scanners: [semgrep, trivy],
    });
    expect(narrow.findings.map((f) => f.location.path).sort()).toEqual([
      "app.ts",
      "package-lock.json",
    ]);
  });

  it("changed-only: the files since the base, and trivy still the whole project", async () => {
    const repo = changedRepo();
    const asked: Record<string, ScanOptions> = {};
    const spy = (id: string, wholeProject = false) =>
      fakeScanner(id, {
        wholeProject,
        findings: id === "trivy" ? [lodash] : [finding({ path: "old.ts" })],
        seen: (options) => {
          asked[id] = options;
        },
      });
    const scanners = [spy("semgrep"), spy("trivy", true)];
    const result = await scan({ root: repo, changedOnly: true, scanners });
    expect(asked.semgrep?.paths).toEqual([join(repo, "new.ts")]);
    expect(asked.trivy?.paths).toEqual([]);
    expect(result.scope).toEqual({ changedOnly: true, base: "main", nothingToScan: false });
    expect(result.findings.map((f) => f.ruleId)).toEqual(["CVE-1"]);
  });

  it("changed-only with nothing changed skips the file scanners only", async () => {
    const repo = changedRepo();
    const scanners = [fakeScanner("semgrep"), fakeScanner("trivy", { wholeProject: true })];
    const result = await scan({ root: repo, changedOnly: true, base: "HEAD", scanners });
    expect(result.scope.nothingToScan).toBe(true);
    expect(result.scanners.map((s) => [s.status, s.message])).toEqual([
      ["skipped", "no relevant changes"],
      ["ok", undefined],
    ]);
  });

  it("tells alike matches apart, so a copy of an accepted line is new", async () => {
    const at = (startLine: number) => finding({ location: { path: "app.ts", startLine } });
    const run = async (...lines: number[]) => {
      const semgrep = fakeScanner("semgrep", { findings: lines.map(at) });
      const { findings } = await scan({ root: featureRepo(), scanners: [semgrep] });
      return findings.map((f) => f.fingerprint);
    };
    const one = await run(3);
    const two = await run(9, 3);
    expect(one).toEqual([at(3).fingerprint]);
    expect(two[0]).toBe(one[0]);
    expect(new Set(two).size).toBe(2);
    expect(await run(9, 3)).toEqual(two);
  });

  it("says what happened to each scanner and keeps what the others found", async () => {
    const missing = { available: false, reason: "not_installed", hint: "install it" } as const;
    const old = { available: false, reason: "unsupported_version", hint: "upgrade" } as const;
    const result = await scan({
      root: featureRepo(),
      scanners: [
        fakeScanner("off", { off: "disabled in the config" }),
        fakeScanner("missing", { availability: missing }),
        fakeScanner("old", { availability: old }),
        fakeScanner("slow", { result: { timedOut: true, exitCode: -1 } }),
        fakeScanner("broken", {
          result: { exitCode: 7, stderr: "bad config" },
          findings: [finding({ scanner: "broken" })],
        }),
      ],
    });
    expect(result.scanners.map((s) => `${s.id} ${s.status} ${s.message}`)).toEqual([
      "off skipped disabled in the config",
      "missing skipped install it",
      "old failed upgrade",
      "slow timeout stopped after 300000 ms",
      "broken failed exit 7: bad config",
    ]);
    expect(result.findings).toHaveLength(1);
  });

  it("drops the same place reported twice, and hides a secret one scanner revealed from every finding", async () => {
    const quoted = finding({
      description: "key hunter22 found",
      location: { path: "app.ts", startLine: 3, snippet: "k = 'hunter22'" },
    });
    const semgrep = fakeScanner("semgrep", { findings: [quoted, quoted] });
    const gitleaks = fakeScanner("gitleaks", { secrets: ["hunter22", ""] });
    const result = await scan({ root: featureRepo(), scanners: [semgrep, gitleaks] });
    expect(result.scanners[0]).toMatchObject({
      findingCount: 1,
      message: "1 duplicate(s) dropped",
    });
    expect(JSON.stringify(result.findings)).not.toContain("hunter22");
  });

  it("hides a line of a secret that spans several, and passes on what a scanner notes", async () => {
    const line = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC";
    const quoted = finding({ location: { path: "app.ts", startLine: 1, snippet: line } });
    const semgrep = fakeScanner("semgrep", { findings: [quoted], note: "1 file(s) skipped" });
    const gitleaks = fakeScanner("gitleaks", { secrets: [`-----BEGIN KEY-----\r\n${line}\r\n`] });
    const result = await scan({ root: featureRepo(), scanners: [semgrep, gitleaks] });
    expect(result.findings[0]?.location.snippet).toBe("REDACTED");
    expect(result.scanners[0]?.message).toBe("1 file(s) skipped");
  });

  it("stops at a config mistake, and needs a base it can find", async () => {
    expect(() => settingsOf({ failOn: "no" })).toThrow(".aidt/config.json");
    const repo = featureRepo();
    git(repo, "branch", "-m", "main", "trunk");
    const changed = { root: repo, changedOnly: true, scanners: [] };
    await expect(scan(changed)).rejects.toThrow("Pass --base");
    await expect(scan({ ...changed, base: "-p" })).rejects.toThrow("not a ref");
  });
});

describe("registry", () => {
  it("registers the three scanners and turns off what the config says", () => {
    const resolved = resolveSettings({ preset: "none", scanners: { trivy: { enabled: false } } });
    if (!resolved.ok) throw new Error("bad settings");
    const entries = registeredScanners(resolved.value);
    expect(entries.map((e) => [e.scanner.id, e.off?.split(":")[0]])).toEqual([
      ["semgrep", "no rules"],
      ["trivy", "disabled in the config"],
      ["gitleaks", undefined],
    ]);
  });
});
