import type { Finding, ProjectContext } from "../findings/finding.ts";
import { dependencyFingerprint, repoPath } from "../findings/fingerprint.ts";
import { trivySeverity } from "../findings/severity.ts";
import type { RawResult, Scanner } from "./scanner.port.ts";
import { detectTool, parseReport, runTool } from "./tool-process.ts";

const INSTALL = "Install it from https://trivy.dev/latest/getting-started/installation/";

const ENV = { TRIVY_DISABLE_TELEMETRY: "true", TRIVY_SKIP_VERSION_CHECK: "true" };

interface Vulnerability {
  VulnerabilityID: string;
  PkgID?: string;
  PkgName: string;
  InstalledVersion: string;
  FixedVersion?: string;
  Severity: string;
  Title?: string;
  Description?: string;
  PrimaryURL?: string;
  References?: string[];
  CweIDs?: string[];
}

interface Target {
  Target: string;
  Packages?: { ID?: string; Locations?: { StartLine: number; EndLine: number }[] }[];
  Vulnerabilities?: Vulnerability[];
}

function parse(raw: RawResult): Target[] {
  const report = parseReport(raw) as { SchemaVersion?: number; Results?: Target[] };
  if (report?.SchemaVersion !== 2) throw new Error("trivy's report is not schema version 2");
  return report.Results ?? [];
}

function toFinding(vuln: Vulnerability, target: Target, ctx: ProjectContext): Finding {
  const { VulnerabilityID: id, PkgName: name, InstalledVersion: version, FixedVersion } = vuln;
  const declared = target.Packages?.find((p) => p.ID === vuln.PkgID)?.Locations?.[0];
  const references = [...new Set([vuln.PrimaryURL, ...(vuln.References ?? [])])]
    .filter((url): url is string => Boolean(url))
    .slice(0, 5);
  return {
    fingerprint: dependencyFingerprint("trivy", id, name),
    scanner: "trivy",
    ruleId: id,
    title: vuln.Title ?? `${id} in ${name}`,
    ...(vuln.Description && { description: vuln.Description }),
    severity: trivySeverity(vuln.Severity),
    originalSeverity: vuln.Severity,
    confidence: "high",
    location: {
      path: repoPath(ctx.root, target.Target),
      // Where the lockfile declares the package; line 1 when Trivy does not say.
      startLine: declared?.StartLine ?? 1,
      ...(declared && { endLine: declared.EndLine }),
    },
    ...(vuln.CweIDs && { cwe: vuln.CweIDs }),
    ...(references.length > 0 && { references }),
    remediation: FixedVersion
      ? `Upgrade ${name}: ${version} is installed, fixed in ${FixedVersion}.`
      : `No fixed version of ${name} is published yet.`,
    package: { name, version, ...(FixedVersion && { fixedIn: FixedVersion }) },
  };
}

/** Trivy over the project's lockfiles. Only vulnerabilities: secrets are Gitleaks' job. */
export function trivyScanner(): Scanner {
  return {
    id: "trivy",
    displayName: "Trivy",
    detect: (ctx) =>
      detectTool(ctx, {
        command: "trivy",
        args: ["--version"],
        range: { min: [0, 50], below: 1 },
        install: INSTALL,
        env: ENV,
      }),
    async run(ctx, { timeoutMs, extraArgs }) {
      // Always the whole project: a transitive CVE has nothing to do with which files changed.
      const args = [
        "fs",
        "--scanners",
        "vuln",
        "--format",
        "json",
        "--list-all-pkgs",
        "--quiet",
        "--timeout",
        `${Math.ceil(timeoutMs / 1000) + 5}s`,
        ...extraArgs,
        ".",
      ];
      const result = await runTool("trivy", args, { cwd: ctx.root, timeoutMs, env: ENV });
      return { scannerId: "trivy", ...result };
    },
    normalize: (raw, ctx) =>
      parse(raw).flatMap((target) =>
        (target.Vulnerabilities ?? []).map((vuln) => toFinding(vuln, target, ctx)),
      ),
  };
}
