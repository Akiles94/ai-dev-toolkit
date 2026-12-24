/** Severities from worst to least: the order the gate and the reports use. */
export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Confidence = "high" | "medium" | "low";

/** Where a finding is. `path` is `/`-separated and relative to the repository root. */
interface Location {
  path: string;
  startLine: number;
  endLine?: number;
  startColumn?: number;
  endColumn?: number;
  snippet?: string;
}

/** One problem a scanner reported, in the same shape whatever the scanner. */
export interface Finding {
  /** Stable and line-independent: see `fingerprint.ts`. */
  fingerprint: string;
  scanner: string;
  ruleId: string;
  title: string;
  description?: string;
  severity: Severity;
  /** The scanner's own severity name, before it was mapped. */
  originalSeverity?: string;
  confidence: Confidence;
  location: Location;
  cwe?: string[];
  owasp?: string[];
  remediation?: string;
  references?: string[];
  /** Dependency findings only. */
  package?: { name: string; version: string; fixedIn?: string };
  /** Accepted in the baseline: still listed, never gated. */
  suppressed?: boolean;
  /** The note someone wrote in the baseline entry. */
  justification?: string;
}

/** What happened with one scanner in a scan. */
export interface ScannerRun {
  id: string;
  status: "ok" | "skipped" | "failed" | "timeout";
  version?: string;
  findingCount: number;
  durationMs: number;
  /** Why it was skipped or how it failed. */
  message?: string;
}

export interface ScanResult {
  findings: Finding[];
  /** One entry per registered scanner, the skipped ones included. */
  scanners: ScannerRun[];
  baseline: { used: boolean; path?: string; suppressed: number };
  /**
   * `nothingToScan`: a changed-only scan with no changed file to read, on a machine that does have
   * a scanner. The only case where no scanner running is not a tool error.
   */
  scope: { changedOnly: boolean; base?: string; nothingToScan: boolean };
  /** ISO 8601. */
  startedAt: string;
  durationMs: number;
}

/** Where the scanned project is. */
export interface ProjectContext {
  root: string;
}

/** Higher is worse: `critical` is 4, `info` is 0. */
export const rank = (severity: Severity): number =>
  SEVERITIES.length - 1 - SEVERITIES.indexOf(severity);

/** Worst first, then by place, so the same scan always lists findings in the same order. */
export function compareFindings(a: Finding, b: Finding): number {
  return (
    rank(b.severity) - rank(a.severity) ||
    a.location.path.localeCompare(b.location.path) ||
    a.location.startLine - b.location.startLine ||
    (a.location.startColumn ?? 0) - (b.location.startColumn ?? 0) ||
    a.ruleId.localeCompare(b.ruleId)
  );
}

/**
 * The findings of the given files. A path matches exactly; one ending in `/` matches everything
 * under that folder. Pure, so a reviewer can ask for the findings of just the section it reads.
 */
export function getFindingsForPaths(result: ScanResult, paths: string[]): Finding[] {
  const wanted = paths.map((path) => path.replaceAll("\\", "/").replace(/^(\.\/)+/, ""));
  return result.findings.filter(({ location }) =>
    wanted.some((path) =>
      path.endsWith("/") ? location.path.startsWith(path) : location.path === path,
    ),
  );
}
