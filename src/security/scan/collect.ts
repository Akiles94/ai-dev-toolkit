import { compareFindings, type Finding } from "../findings/finding.ts";
import { occurrenceFingerprint } from "../findings/fingerprint.ts";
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

/**
 * Tells alike matches of a file apart by their order. The same place reported twice is one finding,
 * and so is an advisory for the same package, wherever it is installed.
 */
function identified(findings: readonly Finding[]): { kept: Finding[]; dropped: number } {
  const byPlace = [...findings].sort(
    (a, b) =>
      a.location.path.localeCompare(b.location.path) ||
      a.location.startLine - b.location.startLine ||
      (a.location.startColumn ?? 0) - (b.location.startColumn ?? 0),
  );
  const places = new Map<string, Set<string>>();
  const kept: Finding[] = [];
  for (const finding of byPlace) {
    const { fingerprint, location } = finding;
    const place = finding.package ? "" : `${location.startLine}:${location.startColumn ?? 0}`;
    const seen = places.get(fingerprint) ?? new Set<string>();
    places.set(fingerprint, seen);
    if (seen.has(place)) continue;
    seen.add(place);
    kept.push({ ...finding, fingerprint: occurrenceFingerprint(fingerprint, seen.size) });
  }
  return { kept, dropped: findings.length - kept.length };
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
    const { kept, dropped } = identified(findings.filter((f) => isCounted(f, selection)));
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
