import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { UsageError } from "../../shared/cli/cli-context.ts";
import type { Finding, ScannerRun, Severity } from "../findings/finding.ts";

// Accepted debt: committed, so that accepting a finding is a diff someone reviews.

interface BaselineEntry {
  scanner: string;
  ruleId: string;
  path: string;
  severity: Severity;
  /** For people, to say why it is accepted. The tool keeps it and never writes one. */
  note: string;
}

export interface Baseline {
  version: 1;
  createdAt: string;
  updatedAt: string;
  findings: Record<string, BaselineEntry>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The baseline, or `undefined` when the project has none. One that cannot be read is an error:
 * ignoring it would fail the build with every accepted finding, or worse, rewrite it.
 */
export async function readBaseline(root: string, path: string): Promise<Baseline | undefined> {
  let raw: string;
  try {
    raw = await readFile(resolve(root, path), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new UsageError(`Cannot read the baseline ${path}: ${(error as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new UsageError(`${path} is not valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(parsed) || parsed.version !== 1 || !isObject(parsed.findings))
    throw new UsageError(`${path} is not a version 1 baseline: fix it or delete it.`);
  return parsed as unknown as Baseline;
}

export async function writeBaseline(root: string, path: string, baseline: Baseline): Promise<void> {
  const full = resolve(root, path);
  await mkdir(dirname(full), { recursive: true });
  await writeFile(full, `${JSON.stringify(baseline, null, 2)}\n`);
}

/** Marks the accepted findings as suppressed; they stay in the list so a report can show them. */
export function applyBaseline(findings: Finding[], baseline: Baseline | undefined): Finding[] {
  return findings.map((finding) => {
    const entry = baseline?.findings[finding.fingerprint];
    if (!entry) return finding;
    return { ...finding, suppressed: true, ...(entry.note && { justification: entry.note }) };
  });
}

export interface BaselineUpdate {
  baseline: Baseline;
  added: number;
  resolved: number;
  /** Entries of scanners that did not run, kept because nothing says they are fixed. */
  kept: number;
}

/**
 * The baseline of this scan. Only a scanner that ran can resolve its entries: one that was not
 * installed, failed or was disabled keeps them as they were.
 */
export function updateBaseline(
  findings: readonly Finding[],
  scanners: readonly ScannerRun[],
  previous: Baseline | undefined,
  now: string,
): BaselineUpdate {
  const ran = new Set(scanners.filter((s) => s.status === "ok").map((s) => s.id));
  const before = Object.entries(previous?.findings ?? {});
  const kept = before.filter(([, entry]) => !ran.has(entry.scanner));
  const current = findings
    .filter((f) => ran.has(f.scanner))
    .map((f): [string, BaselineEntry] => [
      f.fingerprint,
      {
        scanner: f.scanner,
        ruleId: f.ruleId,
        path: f.location.path,
        severity: f.severity,
        note: previous?.findings[f.fingerprint]?.note ?? "",
      },
    ]);
  const next = Object.fromEntries([...kept, ...current].sort(([a], [b]) => a.localeCompare(b)));
  return {
    baseline: {
      version: 1,
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
      findings: next,
    },
    added: current.filter(([id]) => !previous?.findings[id]).length,
    resolved: before.filter(([id]) => !(id in next)).length,
    kept: kept.length,
  };
}
