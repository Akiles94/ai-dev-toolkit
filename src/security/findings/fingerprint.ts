import { createHash } from "node:crypto";
import { isAbsolute, relative, sep } from "node:path";

// The identity of a finding across scans. The line number is never part of it, so code added
// above, or a new indentation, does not turn an accepted finding into a new one.

const hash = (parts: readonly string[]): string =>
  createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 16);

/** A scanner's path (absolute or relative) as `/`-separated, relative to the repository root. */
export function repoPath(root: string, path: string): string {
  const local = isAbsolute(path) ? relative(root, path) : path;
  return local
    .split(sep)
    .join("/")
    .replace(/^(\.\/)+/, "");
}

/** Whitespace runs become one space and the ends are trimmed. Nothing else changes. */
const normalizeSnippet = (text: string): string => text.replace(/\s+/g, " ").trim();

/** A finding in the code: the scanner, the rule, the file and the text it matched. */
export const codeFingerprint = (
  scanner: string,
  ruleId: string,
  path: string,
  snippet: string,
): string => hash([scanner, ruleId, path, normalizeSnippet(snippet)]);

/**
 * The identity of the nth match (1-based) among the alike ones of a file. The first keeps the plain
 * one, so a match added to an accepted one is new. Which of them gets reported follows their order:
 * a copy added above takes the first place, and the one below shows as the new one.
 */
export const occurrenceFingerprint = (fingerprint: string, occurrence: number): string =>
  occurrence === 1 ? fingerprint : hash([fingerprint, String(occurrence)]);

/**
 * A vulnerable dependency: the advisory and the package. Not the version, so a bump that does not
 * fix it keeps its identity.
 */
export const dependencyFingerprint = (
  scanner: string,
  advisory: string,
  packageName: string,
): string => hash([scanner, advisory, packageName]);

/** The whole lines `startLine` to `endLine` (1-based) of a file's text. */
export function linesOf(source: string, startLine: number, endLine: number): string {
  return source
    .split(/\r?\n/)
    .slice(startLine - 1, endLine)
    .join("\n");
}
