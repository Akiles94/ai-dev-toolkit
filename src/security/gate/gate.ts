import { type Finding, rank, type ScanResult, type Severity } from "../findings/finding.ts";

/** `never` reports without failing the build. */
export type FailOn = Severity | "never";

/** 0 passed · 1 findings at or above the threshold · 2 the scan itself is not trustworthy. */
export type ExitCode = 0 | 1 | 2;

/** The findings that fail the gate: at or above the threshold and not accepted in the baseline. */
export function failingFindings(result: ScanResult, failOn: FailOn): Finding[] {
  if (failOn === "never") return [];
  return result.findings.filter((f) => !f.suppressed && rank(f.severity) >= rank(failOn));
}

/**
 * Whether part of the scan did not happen: a scanner crashed or timed out, or none ran at all.
 * A scanner that is not installed is only a problem when it leaves nothing.
 */
export function isDegraded({ scanners, scope }: ScanResult): boolean {
  if (scanners.some((s) => s.status === "failed" || s.status === "timeout")) return true;
  return !scope.nothingToScan && !scanners.some((s) => s.status === "ok");
}

/** A tool error wins over findings: the two must never share a code. */
export function exitCode(result: ScanResult, failOn: FailOn): ExitCode {
  if (isDegraded(result)) return 2;
  return failingFindings(result, failOn).length > 0 ? 1 : 0;
}
