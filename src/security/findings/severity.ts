import type { Confidence, Severity } from "./finding.ts";

// Each scanner's scale, mapped once. No numeric score is invented.

/** Semgrep's classic levels, and the four that newer rules may use instead. */
const SEMGREP: Record<string, Severity> = {
  CRITICAL: "critical",
  ERROR: "high",
  HIGH: "high",
  WARNING: "medium",
  MEDIUM: "medium",
  INFO: "low",
  LOW: "low",
  INVENTORY: "info",
  EXPERIMENT: "info",
};

/** A level we do not know is `medium`, so a new Semgrep level is never silently the lowest. */
export const semgrepSeverity = (level: string): Severity =>
  SEMGREP[level.toUpperCase()] ?? "medium";

const TRIVY: Record<string, Severity> = {
  CRITICAL: "critical",
  HIGH: "high",
  MEDIUM: "medium",
  LOW: "low",
  UNKNOWN: "info",
};

export const trivySeverity = (level: string): Severity => TRIVY[level.toUpperCase()] ?? "info";

/** Semgrep's rule metadata says `HIGH`, `MEDIUM` or `LOW`; a rule without it is `medium`. */
export function semgrepConfidence(value: unknown): Confidence {
  const level = typeof value === "string" ? value.toLowerCase() : "";
  return level === "high" || level === "low" ? level : "medium";
}
