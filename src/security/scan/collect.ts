import { compareFindings, type Finding } from "../findings/finding.ts";
import { isSelected, matchesAny } from "./file-filter.ts";
import type { ScannerOutcome } from "./run-scanner.ts";

/** Which files count in this scan. */
export interface Selection {
  /** Tracked and new files: an ignored one is not part of the project. */
  project: ReadonlySet<string>;
  changed?: ReadonlySet<string> | undefined;
  include: readonly string[] | undefined;
  exclude: readonly string[];
}

/** A dependency finding only answers to `exclude`: it is about a lockfile, not about code. */
function isCounted(finding: Finding, selection: Selection): boolean {
  const { project, changed, include, exclude } = selection;
  const { path } = finding.location;
  if (finding.package) return !matchesAny(path, exclude);
  if (!project.has(path) || (changed && !changed.has(path))) return false;
  return isSelected(path, include, exclude);
}

/** Two findings with the same identity are one: the first in the file stays. */
function unique(findings: readonly Finding[]): { kept: Finding[]; dropped: number } {
  const byPlace = [...findings].sort(
    (a, b) =>
      a.location.path.localeCompare(b.location.path) ||
      a.location.startLine - b.location.startLine ||
      (a.location.startColumn ?? 0) - (b.location.startColumn ?? 0),
  );
  const seen = new Map<string, Finding>();
  for (const finding of byPlace)
    if (!seen.has(finding.fingerprint)) seen.set(finding.fingerprint, finding);
  return { kept: [...seen.values()], dropped: findings.length - seen.size };
}

/**
 * What to hide: each secret, and each long line of one that spans several, so a report that quotes
 * only part of a private key does not show it. Longest first, so one inside another goes whole.
 */
function hidden(secrets: readonly string[]): string[] {
  const parts = secrets.flatMap((secret) => {
    const text = secret.replace(/\r\n/g, "\n");
    const lines = text.split("\n").filter((line) => line.length >= 16);
    return [text, ...lines];
  });
  return [...new Set(parts)].filter((part) => part !== "").sort((a, b) => b.length - a.length);
}

/** Replaces every revealed secret in the texts a report shows. */
function scrub(finding: Finding, secrets: readonly string[]): Finding {
  if (secrets.length === 0) return finding;
  const clean = (text: string): string =>
    secrets.reduce((done, secret) => done.replaceAll(secret, "REDACTED"), text);
  const { title, description, location } = finding;
  return {
    ...finding,
    title: clean(title),
    ...(description && { description: clean(description) }),
    location: {
      ...location,
      ...(location.snippet && { snippet: clean(location.snippet) }),
    },
  };
}

/** The findings of every scanner as one list, and each scanner's final count. */
export function collect(outcomes: readonly ScannerOutcome[], selection: Selection) {
  const secrets = hidden(outcomes.flatMap((o) => o.secrets));
  const parts = outcomes.map(({ run, findings }) => {
    const { kept, dropped } = unique(findings.filter((f) => isCounted(f, selection)));
    const note = dropped > 0 ? `${dropped} duplicate(s) dropped` : undefined;
    const message = [run.message, note].filter(Boolean).join("; ");
    return {
      run: { ...run, findingCount: kept.length, ...(message && { message }) },
      findings: kept,
    };
  });
  return {
    scanners: parts.map((part) => part.run),
    findings: parts
      .flatMap((part) => part.findings)
      .map((finding) => scrub(finding, secrets))
      .sort(compareFindings),
  };
}
