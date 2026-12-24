import type { Finding, ProjectContext, ScannerRun } from "../findings/finding.ts";
import type { RegisteredScanner } from "../scanners/registry.ts";
import type { Availability, RawResult, ScanOptions } from "../scanners/scanner.port.ts";

/** One scanner's part of a scan. */
export interface ScannerOutcome {
  run: ScannerRun;
  findings: Finding[];
  secrets: string[];
}

const notRun = (id: string, status: "skipped" | "failed", message: string): ScannerOutcome => ({
  run: { id, status, findingCount: 0, durationMs: 0, message },
  findings: [],
  secrets: [],
});

/** The last lines of what a scanner wrote when it stopped, enough to say why. */
const why = (raw: RawResult): string => {
  const said = raw.stderr.trim().split("\n").slice(-3).join(" ").trim();
  return said ? `exit ${raw.exitCode}: ${said}` : `exit ${raw.exitCode}`;
};

/** What a finished run found. A run that stopped half way keeps what it did report. */
function read(entry: RegisteredScanner, raw: RawResult, ctx: ProjectContext) {
  const { scanner } = entry;
  const clean = raw.exitCode === 0 && !raw.timedOut;
  try {
    return {
      findings: scanner.normalize(raw, ctx),
      secrets: scanner.secrets?.(raw) ?? [],
      ...(clean ? { status: "ok" as const } : { status: "failed" as const, message: why(raw) }),
    };
  } catch (error) {
    const message = clean ? (error as Error).message : why(raw);
    return { findings: [], secrets: [], status: "failed" as const, message };
  }
}

/**
 * Runs one scanner and never throws: whatever goes wrong is its status. `skip` says why it has
 * nothing to do in this scan.
 */
export async function runScanner(
  entry: RegisteredScanner,
  ctx: ProjectContext,
  found: Availability | undefined,
  options: Omit<ScanOptions, "extraArgs">,
  skip: string | undefined,
): Promise<ScannerOutcome> {
  const { id } = entry.scanner;
  if (entry.off || !found) return notRun(id, "skipped", entry.off ?? "not looked up");
  if (!found.available) {
    const status = found.reason === "not_installed" ? "skipped" : "failed";
    return notRun(id, status, found.hint);
  }
  if (skip) return notRun(id, "skipped", skip);
  const began = Date.now();
  try {
    const raw = await entry.scanner.run(ctx, { ...options, extraArgs: [...entry.extraArgs] });
    const { findings, secrets, status, ...rest } = read(entry, raw, ctx);
    const note = status === "ok" ? entry.scanner.note?.(raw) : undefined;
    const timedOut = raw.timedOut && {
      status: "timeout" as const,
      message: `stopped after ${options.timeoutMs} ms`,
    };
    return {
      run: {
        id,
        version: found.version,
        findingCount: findings.length,
        durationMs: Date.now() - began,
        status,
        ...(note && { message: note }),
        ...rest,
        ...timedOut,
      },
      findings,
      secrets,
    };
  } catch (error) {
    return notRun(id, "failed", (error as Error).message);
  }
}
