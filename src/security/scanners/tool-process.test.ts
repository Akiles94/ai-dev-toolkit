import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gitleaksScanner } from "./gitleaks.ts";
import type { Scanner } from "./scanner.port.ts";
import { semgrepScanner } from "./semgrep.ts";
import { readSources, runTool, supportedVersion } from "./tool-process.ts";
import { trivyScanner } from "./trivy.ts";

const cwd = tmpdir();
const node = (script: string, timeoutMs = 20_000) =>
  runTool(process.execPath, ["-e", script], { cwd, timeoutMs });

describe("running a scanner", () => {
  it("returns what the program printed and how it ended", async () => {
    const done = await node("console.log('out'); console.error('why'); process.exit(3)");
    expect(done).toMatchObject({ exitCode: 3, stdout: "out\n", stderr: "why\n", timedOut: false });
  });

  it("stops one that takes too long", async () => {
    const done = await node("setInterval(() => {}, 1000)", 200);
    expect(done.timedOut).toBe(true);
    expect(done.exitCode).not.toBe(0);
  });

  it("says when the program is not installed", async () => {
    const done = await runTool("aidt-no-such-scanner", [], { cwd, timeoutMs: 1000 });
    expect(done.notFound).toBe(true);
  });

  it("accepts the versions it supports, and no others", () => {
    const range = { min: [8, 22], below: 9 } as const;
    expect(supportedVersion("v8.30.1", range)).toEqual({ version: "8.30.1", supported: true });
    expect(supportedVersion("8.21.0", range)?.supported).toBe(false);
    expect(supportedVersion("9.0.0", range)?.supported).toBe(false);
    expect(supportedVersion("version is set by build process", range)).toBeUndefined();
  });

  it("leaves out a file it cannot read", async () => {
    expect(await readSources(cwd, ["aidt-no-such-file"])).toEqual({});
  });
});

/** A folder with a program of that name that records its arguments and prints `stdout`. */
function fakeProgram(name: string, version: string, stdout: string): string {
  const bin = mkdtempSync(join(tmpdir(), "aidt-bin-"));
  const script = `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes("--version") || args[0] === "version") console.log(${JSON.stringify(version)});
else {
  require("node:fs").writeFileSync(${JSON.stringify(join(bin, "args.json"))}, JSON.stringify(args));
  process.stdout.write(${JSON.stringify(stdout)});
}`;
  writeFileSync(join(bin, name), script);
  chmodSync(join(bin, name), 0o755);
  vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
  return bin;
}

const options = { paths: ["/p/a.js"], timeoutMs: 20_000, extraArgs: ["--extra"] };

async function launch(scanner: Scanner, bin: string) {
  const ctx = { root: bin };
  const found = await scanner.detect(ctx);
  const raw = await scanner.run(ctx, options);
  const args: string[] = JSON.parse(readFileSync(join(bin, "args.json"), "utf8"));
  return { found, raw, args };
}

// The fake programs are scripts with a shebang, which Windows cannot run by name.
describe.skipIf(process.platform === "win32")("how each scanner is called", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("semgrep: its rules, the excluded globs, no metrics and the files to read", async () => {
    const report = { results: [{ path: "a.js" }] };
    const bin = fakeProgram("semgrep", "1.190.0", JSON.stringify(report));
    writeFileSync(join(bin, "a.js"), "eval(x)\n");
    const { found, raw, args } = await launch(semgrepScanner(["p/nodejs"], ["**/dist/**"]), bin);
    expect(found).toEqual({ available: true, version: "1.190.0" });
    expect(args.join(" ")).toBe(
      "scan --json --metrics=off --disable-version-check --config p/nodejs --exclude **/dist/** --extra /p/a.js",
    );
    expect(raw.sources).toEqual({ "a.js": "eval(x)\n" });
  });

  it("trivy: only vulnerabilities, always the whole project", async () => {
    const bin = fakeProgram("trivy", "Version: 0.77.0", '{"SchemaVersion":2}');
    const { found, args } = await launch(trivyScanner(), bin);
    expect(found).toEqual({ available: true, version: "0.77.0" });
    expect(args.join(" ")).toContain("fs --scanners vuln --format json");
    expect(args.at(-1)).toBe(".");
    expect(args).not.toContain("/p/a.js");
  });

  it("gitleaks: the report on standard output, and an old version is refused", async () => {
    const bin = fakeProgram("gitleaks", "8.19.0", "[]");
    const { found, args } = await launch(gitleaksScanner(), bin);
    expect(found).toMatchObject({ available: false, reason: "unsupported_version" });
    expect(args.join(" ")).toContain("--report-path - --extra .");
  });
});
