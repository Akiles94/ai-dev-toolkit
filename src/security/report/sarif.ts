import type {
  Finding,
  ProjectContext,
  ScannerRun,
  ScanResult,
  Severity,
} from "../findings/finding.ts";

// SARIF 2.1.0, the format code scanning and the editors' viewers already read.

export interface SarifLog {
  $schema: string;
  version: "2.1.0";
  runs: Record<string, unknown>[];
}

const NAMES: Record<string, string> = {
  semgrep: "Semgrep",
  trivy: "Trivy",
  gitleaks: "Gitleaks",
};

const LEVELS: Record<Severity, "error" | "warning" | "note"> = {
  critical: "error",
  high: "error",
  medium: "warning",
  low: "note",
  info: "note",
};

/** A repository path as a relative URI: each part encoded, the separators kept. */
const uri = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

const isWebLink = (text: string | undefined): text is string => /^https?:\/\/\S+$/.test(text ?? "");

function rule(finding: Finding) {
  const help = finding.references?.find(isWebLink);
  return {
    id: finding.ruleId,
    shortDescription: { text: finding.title },
    ...(help && { helpUri: help }),
    properties: {
      tags: ["security", ...(finding.cwe ?? []), ...(finding.owasp ?? [])],
    },
  };
}

function region({ startLine, endLine, startColumn, endColumn, snippet }: Finding["location"]) {
  return {
    startLine,
    ...(endLine && { endLine }),
    ...(startColumn && { startColumn }),
    ...(endColumn && { endColumn }),
    ...(snippet && { snippet: { text: snippet } }),
  };
}

function sarifResult(finding: Finding, ruleIndex: number) {
  const { cwe, owasp, confidence, severity, originalSeverity, justification } = finding;
  return {
    ruleId: finding.ruleId,
    ruleIndex,
    level: LEVELS[severity],
    message: { text: finding.description || finding.title },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: uri(finding.location.path), uriBaseId: "%SRCROOT%" },
          region: region(finding.location),
        },
      },
    ],
    partialFingerprints: { aidtFingerprint: finding.fingerprint },
    ...(finding.suppressed && {
      suppressions: [{ kind: "external", ...(justification && { justification }) }],
    }),
    properties: {
      severity,
      ...(originalSeverity && { originalSeverity }),
      confidence,
      ...(cwe && { cwe }),
      ...(owasp && { owasp }),
      ...(finding.package && { package: finding.package }),
    },
  };
}

function sarifRun(run: ScannerRun, findings: readonly Finding[]) {
  const rules = new Map<string, Finding>();
  for (const finding of findings)
    if (!rules.has(finding.ruleId)) rules.set(finding.ruleId, finding);
  const ids = [...rules.keys()];
  return {
    tool: {
      driver: {
        name: NAMES[run.id] ?? run.id,
        ...(run.version && { version: run.version }),
        rules: [...rules.values()].map(rule),
      },
    },
    results: findings.map((f) => sarifResult(f, ids.indexOf(f.ruleId))),
  };
}

/**
 * One run per scanner that completed. A skipped or failed one is left out on purpose: an empty run
 * would tell code scanning that its alerts are fixed.
 */
export function toSarif(result: ScanResult, _ctx: ProjectContext): SarifLog {
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: result.scanners
      .filter((run) => run.status === "ok")
      .map((run) =>
        sarifRun(
          run,
          result.findings.filter((f) => f.scanner === run.id),
        ),
      ),
  };
}
