import { type Finding, type ScanResult, SEVERITIES } from "../findings/finding.ts";

// The report a reviewer (person or agent) reads in one pass.

const MAX_FINDINGS = 50;
const SNIPPET_LINES = 5;
const MAX_LINE = 200;
const MAX_DESCRIPTION = 500;

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Text from a rule or a path, kept from breaking a table or becoming markup. */
const mdText = (text: string): string => oneLine(text).replace(/([\\`*_[\]<>|])/g, "\\$1");

const place = ({ location }: Finding): string => `${location.path}:${location.startLine}`;

/** A code block whose fence is longer than any in the code, so the code cannot close it. */
function fenced(snippet: string): string[] {
  const lines = snippet.split("\n");
  const shown = lines.slice(0, SNIPPET_LINES).map((line) => cut(line, MAX_LINE));
  if (lines.length > SNIPPET_LINES) shown.push("…");
  const longest = Math.max(2, ...(snippet.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return [fence, ...shown, fence];
}

function detail(finding: Finding, index: number): string[] {
  const { severity, scanner, ruleId, description, remediation, location } = finding;
  return [
    `### ${index + 1}. ${severity} · ${mdText(finding.title)}`,
    "",
    `${mdText(place(finding))} · ${scanner} · ${mdText(ruleId)}`,
    "",
    ...(description ? [mdText(cut(oneLine(description), MAX_DESCRIPTION)), ""] : []),
    ...(location.snippet ? [...fenced(location.snippet), ""] : []),
    ...(remediation ? [`Fix: ${mdText(remediation)}`, ""] : []),
  ];
}

function header(result: ScanResult, fresh: readonly Finding[]): string[] {
  const counts = SEVERITIES.map((severity) => {
    const n = fresh.filter((f) => f.severity === severity).length;
    return `${n} ${severity}`;
  });
  const ran = result.scanners
    .filter((s) => s.status === "ok")
    .map((s) => `${s.id}${s.version ? ` ${s.version}` : ""}`);
  const { changedOnly, base } = result.scope;
  return [
    "# Security scan",
    "",
    `New findings: ${fresh.length} (${counts.join(", ")})`,
    `Accepted in the baseline: ${result.baseline.suppressed}`,
    `Scanners run: ${ran.join(", ") || "none"}`,
    ...(changedOnly
      ? [`Scope: files changed since ${mdText(base ?? "")} (dependencies: the whole project)`]
      : []),
    `Duration: ${Math.round(result.durationMs / 1000)} s`,
    "",
  ];
}

function table(findings: readonly Finding[]): string[] {
  return [
    "| Severity | Where | Rule | Finding |",
    "|---|---|---|---|",
    ...findings.map(
      (f) =>
        `| ${f.severity} | ${mdText(place(f))} | ${mdText(f.ruleId)} | ${mdText(cut(f.title, 100))} |`,
    ),
    "",
  ];
}

function incomplete(result: ScanResult): string[] {
  const missing = result.scanners.filter((s) => s.status !== "ok");
  if (missing.length === 0) return [];
  return [
    "<details>",
    `<summary>Scanners that did not complete (${missing.length})</summary>`,
    "",
    ...missing.map((s) => `- **${s.id}** ${s.status}: ${mdText(s.message ?? "")}`),
    "",
    "</details>",
    "",
  ];
}

export function toMarkdown(result: ScanResult): string {
  const fresh = result.findings.filter((f) => !f.suppressed);
  const shown = fresh.slice(0, MAX_FINDINGS);
  const rest = fresh.length - shown.length;
  return [
    ...header(result, fresh),
    ...(shown.length > 0 ? [...table(shown), ...shown.flatMap(detail)] : []),
    ...(rest > 0 ? [`…and ${rest} more, see security.sarif`, ""] : []),
    ...incomplete(result),
  ].join("\n");
}
