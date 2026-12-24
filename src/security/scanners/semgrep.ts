import type { Finding, ProjectContext } from "../findings/finding.ts";
import { codeFingerprint, linesOf, repoPath } from "../findings/fingerprint.ts";
import { semgrepConfidence, semgrepSeverity } from "../findings/severity.ts";
import type { RawResult, Scanner } from "./scanner.port.ts";
import { detectTool, parseReport, readSources, runTool } from "./tool-process.ts";

const INSTALL = "Install it with: pipx install semgrep (https://semgrep.dev/docs/getting-started/)";

/** Nothing is sent home, and no time is spent asking whether there is a newer Semgrep. */
const ENV = { SEMGREP_SEND_METRICS: "off", SEMGREP_ENABLE_VERSION_CHECK: "0" };

/** Beyond this the file list may not fit a command line: scan the project and filter afterwards. */
const MAX_ARGUMENTS = 24_000;

/** Rules about credentials: the matched code is the secret, so it is never quoted. */
const SECRET_CWE = ["CWE-259", "CWE-321", "CWE-798"];
const SECRET_RULE = /secret|credential|password|passwd|token|api[-_.]?key|private[-_.]?key/i;

interface SemgrepResult {
  check_id: string;
  path: string;
  start: { line: number; col: number };
  end: { line: number; col: number };
  extra: { message: string; severity: string; metadata?: Record<string, unknown> };
}

interface SemgrepReport {
  results: SemgrepResult[];
  errors?: { path?: string }[];
}

function parse(raw: RawResult): SemgrepReport {
  const report = parseReport(raw) as SemgrepReport;
  if (!Array.isArray(report?.results)) throw new Error("semgrep's report has no results list");
  return report;
}

const strings = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === "string");

/** `CWE-95: Eval Injection` → `CWE-95`; `A03:2021 - Injection` → `A03:2021`. */
const codes = (value: unknown, pattern: RegExp): string[] =>
  strings(value).flatMap((text) => text.match(pattern)?.[0] ?? []);

/**
 * Semgrep Community answers `requires login` instead of the matched code, so the lines are read
 * from the file.
 */
function toFinding(result: SemgrepResult, raw: RawResult, ctx: ProjectContext): Finding {
  const source = raw.sources?.[result.path];
  if (source === undefined) throw new Error(`Cannot read ${result.path}, which semgrep reported`);
  const { check_id: ruleId, start, end, extra } = result;
  const metadata = extra.metadata ?? {};
  const path = repoPath(ctx.root, result.path);
  const snippet = linesOf(source, start.line, end.line);
  const cwe = codes(metadata.cwe, /CWE-\d+/);
  const owasp = codes(metadata.owasp, /A\d{2}:\d{4}/);
  const references = strings(metadata.references);
  const secret = SECRET_RULE.test(ruleId) || cwe.some((id) => SECRET_CWE.includes(id));
  return {
    fingerprint: codeFingerprint("semgrep", ruleId, path, snippet),
    scanner: "semgrep",
    ruleId,
    title: ruleId.split(".").at(-1) ?? ruleId,
    description: extra.message,
    severity: semgrepSeverity(extra.severity),
    originalSeverity: extra.severity,
    confidence: semgrepConfidence(metadata.confidence),
    location: {
      path,
      startLine: start.line,
      endLine: end.line,
      startColumn: start.col,
      endColumn: end.col,
      ...(!secret && { snippet }),
    },
    ...(cwe.length > 0 && { cwe }),
    ...(owasp.length > 0 && { owasp }),
    ...(references.length > 0 && { references }),
  };
}

/** Semgrep succeeds when it cannot parse part of a file: say so, or it looks scanned. */
function partial(raw: RawResult): string | undefined {
  if (!raw.stdout.startsWith("{")) return undefined;
  const paths = [...new Set((parse(raw).errors ?? []).flatMap((e) => e.path ?? []))];
  if (paths.length === 0) return undefined;
  const more = paths.length > 3 ? "…" : "";
  return `${paths.length} file(s) not fully analysed: ${paths.slice(0, 3).join(", ")}${more}`;
}

/** Semgrep with the given rule sets (registry names such as `p/nodejs`, or rule files). */
export function semgrepScanner(configs: readonly string[], exclude: readonly string[]): Scanner {
  return {
    id: "semgrep",
    displayName: "Semgrep",
    detect: (ctx) =>
      detectTool(ctx, {
        command: "semgrep",
        args: ["--version"],
        range: { min: [1, 0], below: 2 },
        install: INSTALL,
        env: ENV,
      }),
    async run(ctx, { paths, timeoutMs, extraArgs }) {
      const fits = paths.join(" ").length <= MAX_ARGUMENTS;
      const args = [
        "scan",
        "--json",
        "--metrics=off",
        "--disable-version-check",
        ...configs.flatMap((config) => ["--config", config]),
        ...exclude.flatMap((glob) => ["--exclude", glob]),
        ...extraArgs,
        ...(fits ? paths : []),
      ];
      const result = await runTool("semgrep", args, { cwd: ctx.root, timeoutMs, env: ENV });
      const raw: RawResult = { scannerId: "semgrep", ...result };
      // A run that failed half way may still have findings worth reading.
      const found = result.stdout.startsWith("{") ? parse(raw).results : [];
      const sources = await readSources(
        ctx.root,
        found.map((r) => r.path),
      );
      return { ...raw, sources };
    },
    normalize: (raw, ctx) => parse(raw).results.map((result) => toFinding(result, raw, ctx)),
    note: partial,
  };
}
