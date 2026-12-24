import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type CliContext, print, UsageError } from "../../shared/cli/cli-context.ts";
import { prepareIgnoredFolder } from "../../shared/files/ignored-folder.ts";
import type { SecuritySettings } from "../config/security-settings.ts";
import type { ScannerRun, ScanResult } from "../findings/finding.ts";
import {
  applyBaseline,
  type BaselineUpdate,
  readBaseline,
  updateBaseline,
  writeBaseline,
} from "../gate/baseline.ts";
import { exitCode, failingFindings, isDegraded } from "../gate/gate.ts";
import { toMarkdown } from "../report/markdown.ts";
import { toSarif } from "../report/sarif.ts";
import { scan, settingsOf } from "../scan/scan.ts";
import type { RegisteredScanner } from "../scanners/registry.ts";

/** Findings listed in the terminal; the report has them all. */
const LISTED = 20;

async function writeReports(root: string, dir: string, result: ScanResult): Promise<string> {
  await prepareIgnoredFolder(root, dir, "Security reports: made again by aidt security scan.");
  const sarif = `${JSON.stringify(toSarif(result, { root }), null, 2)}\n`;
  await writeFile(join(root, dir, "security.sarif"), sarif);
  await writeFile(join(root, dir, "security.md"), toMarkdown(result));
  return `Reports: ${dir}/security.md, ${dir}/security.sarif`;
}

function scannerLine({ id, status, version, findingCount, message }: ScannerRun): string {
  const ran = status === "ok" ? `${version ?? ""} · ${findingCount} finding(s)` : "";
  const why = message ? `${ran ? " · " : ""}${message}` : "";
  return `  ${id.padEnd(9)} ${status.padEnd(8)} ${ran}${why}`;
}

function summary(result: ScanResult, settings: SecuritySettings): string[] {
  const fresh = result.findings.length - result.baseline.suppressed;
  const failing = failingFindings(result, settings.failOn);
  const listed = failing.slice(0, LISTED);
  return [
    ...(result.scope.nothingToScan ? [`No relevant changes since ${result.scope.base}.`] : []),
    `Security: ${fresh} new finding(s), ${result.baseline.suppressed} accepted in the baseline`,
    ...result.scanners.map(scannerLine),
    ...(listed.length > 0 ? [`New findings at or above ${settings.failOn}:`] : []),
    ...listed.map(
      (f) => `  ${f.severity.padEnd(8)} ${f.location.path}:${f.location.startLine}  ${f.ruleId}`,
    ),
    ...(failing.length > LISTED ? [`  …and ${failing.length - LISTED} more`] : []),
  ];
}

const GATE = [
  "Gate: passed",
  "Gate: failed",
  "Gate: not reliable, a scanner failed or none ran (exit 2)",
] as const;

function updated({ baseline, added, resolved, kept }: BaselineUpdate, path: string): string {
  const total = Object.keys(baseline.findings).length;
  const held = kept > 0 ? `, ${kept} kept from scanners that did not run` : "";
  return `Baseline: ${path}: ${total} accepted (added ${added}, resolved: ${resolved}${held}). Commit it.`;
}

/** `--update-baseline`: everything the scan found is accepted from now on. */
async function accept(context: CliContext, settings: SecuritySettings, result: ScanResult) {
  const { root } = context;
  // With no scanner there is nothing to accept, and nothing to say about what was fixed.
  if (!result.scanners.some((s) => s.status === "ok")) {
    print([...summary(result, settings), GATE[2]].join("\n"));
    return 2;
  }
  const previous = await readBaseline(root, settings.baselinePath);
  const now = new Date().toISOString();
  const update = updateBaseline(result.findings, result.scanners, previous, now);
  await writeBaseline(root, settings.baselinePath, update.baseline);
  const findings = applyBaseline(result.findings, update.baseline);
  const accepted: ScanResult = {
    ...result,
    findings,
    baseline: {
      used: true,
      path: settings.baselinePath,
      suppressed: findings.filter((f) => f.suppressed).length,
    },
  };
  const degraded = isDegraded(accepted);
  print(
    [
      ...summary(accepted, settings),
      updated(update, settings.baselinePath),
      await writeReports(root, settings.reportDir, accepted),
      ...(degraded ? [GATE[2]] : []),
    ].join("\n"),
  );
  return degraded ? 2 : 0;
}

async function scanProject(context: CliContext, scanners?: RegisteredScanner[]): Promise<number> {
  const { root, config, flags } = context;
  const changedOnly = flags["changed-only"] ?? false;
  const update = flags["update-baseline"] ?? false;
  if (changedOnly && update)
    throw new UsageError("--update-baseline needs the whole project: drop --changed-only.");
  if (flags.base && !changedOnly) throw new UsageError("--base goes with --changed-only.");
  const settings = settingsOf(config.security);
  const result = await scan({
    root,
    config: config.security,
    changedOnly,
    base: flags.base,
    ...(scanners && { scanners }),
  });
  if (update) return accept(context, settings, result);
  const code = exitCode(result, settings.failOn);
  const reports = await writeReports(root, settings.reportDir, result);
  print([...summary(result, settings), reports, GATE[code]].join("\n"));
  return code;
}

/** `aidt security <action>`. `scanners` replaces the registered ones, for tests. */
export async function securityCommand(
  context: CliContext,
  action: string | undefined,
  scanners?: RegisteredScanner[],
): Promise<number> {
  if (action === "scan") return scanProject(context, scanners);
  throw new UsageError(
    `Unknown security action "${action ?? ""}". Use: aidt security scan [--changed-only]`,
  );
}
