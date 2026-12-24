import type { Finding, ProjectContext } from "../findings/finding.ts";
import { codeFingerprint, linesOf, repoPath } from "../findings/fingerprint.ts";
import type { RawResult, Scanner } from "./scanner.port.ts";
import { detectTool, parseReport, readSources, runTool } from "./tool-process.ts";

const INSTALL = "Install it from https://github.com/gitleaks/gitleaks#installing";

interface Leak {
  RuleID: string;
  Description: string;
  StartLine: number;
  EndLine: number;
  Match: string;
  Secret: string;
  File: string;
}

function parse(raw: RawResult): Leak[] {
  const report = parseReport(raw);
  if (!Array.isArray(report)) throw new Error("gitleaks' report is not a list");
  return report as Leak[];
}

/**
 * The line with the secret hidden. The fingerprint hashes the line as it is, so two secrets on
 * alike lines stay two findings, and a new one is never mistaken for an accepted one.
 */
function toFinding(leak: Leak, raw: RawResult, ctx: ProjectContext): Finding {
  const source = raw.sources?.[leak.File];
  if (source === undefined) throw new Error(`Cannot read ${leak.File}, which gitleaks reported`);
  const path = repoPath(ctx.root, leak.File);
  const lines = linesOf(source, leak.StartLine, leak.EndLine);
  // A secret over several lines may not be found as written; then nothing of the line is shown.
  const hidden = lines.includes(leak.Secret)
    ? lines.replaceAll(leak.Secret, "REDACTED")
    : "REDACTED";
  return {
    // The match goes in too: a decoded secret is not on the line as written.
    fingerprint: codeFingerprint("gitleaks", leak.RuleID, path, `${lines} ${leak.Secret}`),
    scanner: "gitleaks",
    ruleId: leak.RuleID,
    title: `Secret: ${leak.RuleID}`,
    description: leak.Description,
    severity: "critical",
    confidence: "medium",
    location: { path, startLine: leak.StartLine, endLine: leak.EndLine, snippet: hidden },
    cwe: ["CWE-798"],
    remediation: "Revoke and rotate this secret, then take it out of the code.",
  };
}

/** Gitleaks over the files as they are now, not over the git history. */
export function gitleaksScanner(): Scanner {
  return {
    id: "gitleaks",
    displayName: "Gitleaks",
    // 8.22 is the first that writes its report to standard output, so secrets never touch disk.
    detect: (ctx) =>
      detectTool(ctx, {
        command: "gitleaks",
        args: ["version"],
        range: { min: [8, 22], below: 9 },
        install: INSTALL,
      }),
    async run(ctx, { timeoutMs, extraArgs }) {
      // It takes one path: always the project, and the files that count are filtered afterwards.
      const args = [
        "dir",
        "--no-banner",
        "--exit-code",
        "0",
        "--report-format",
        "json",
        "--report-path",
        "-",
        ...extraArgs,
        ".",
      ];
      const result = await runTool("gitleaks", args, { cwd: ctx.root, timeoutMs });
      const raw: RawResult = { scannerId: "gitleaks", ...result };
      const found = result.stdout.startsWith("[") ? parse(raw) : [];
      const sources = await readSources(
        ctx.root,
        found.map((leak) => leak.File),
      );
      return { ...raw, sources };
    },
    normalize: (raw, ctx) => parse(raw).map((leak) => toFinding(leak, raw, ctx)),
    secrets: (raw) => (raw.stdout.startsWith("[") ? parse(raw).map((leak) => leak.Secret) : []),
  };
}
