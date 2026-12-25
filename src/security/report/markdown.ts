import { type Finding, type ScanResult, SEVERITIES } from "../findings/finding.ts";

// The report a reviewer (person or agent) reads in one pass.

const MAX_FINDINGS = 50;
const MAX_PACKAGES = 50;
const MAX_ADVISORIES = 10;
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

type Vulnerable = Finding & { package: NonNullable<Finding["package"]> };

const isVulnerable = (finding: Finding): finding is Vulnerable => finding.package !== undefined;

/** The findings in the code and its secrets: each with what was matched and how to fix it. */
function code(findings: readonly Finding[]): string[] {
  if (findings.length === 0) return [];
  const shown = findings.slice(0, MAX_FINDINGS);
  const rest = findings.length - shown.length;
  return [
    "## Code and secrets",
    "",
    ...table(shown),
    ...shown.flatMap(detail),
    ...(rest > 0 ? [`…and ${rest} more, see security.sarif`, ""] : []),
  ];
}

/** One row for a package, from its advisories, worst first. */
function packageRow(advisories: readonly Vulnerable[]): string {
  const [worst] = advisories as [Vulnerable, ...Vulnerable[]];
  const installed = [...new Set(advisories.map((f) => f.package.version))].join(", ");
  const listed = advisories.slice(0, MAX_ADVISORIES).map((f) => {
    const fix = f.package.fixedIn ? `fixed in ${f.package.fixedIn}` : "no fix";
    return `${f.ruleId} (${fix})`;
  });
  const rest = advisories.length - listed.length;
  const all = `${mdText(listed.join("; "))}${rest > 0 ? `; +${rest} more` : ""}`;
  return `| ${worst.severity} | ${mdText(worst.package.name)} | ${mdText(installed)} | ${all} | ${mdText(place(worst))} |`;
}

/** Grouped by package: an upgrade fixes them together, and there are usually many. */
function dependencies(findings: readonly Vulnerable[]): string[] {
  if (findings.length === 0) return [];
  const packages = [...Map.groupBy(findings, (f) => f.package.name).values()];
  const rest = packages.length - MAX_PACKAGES;
  return [
    "## Dependencies",
    "",
    `${findings.length} advisories in ${packages.length} package(s).`,
    "",
    "| Severity | Package | Installed | Advisories | Where |",
    "|---|---|---|---|---|",
    ...packages.slice(0, MAX_PACKAGES).map(packageRow),
    "",
    ...(rest > 0 ? [`…and ${rest} more package(s), see security.sarif`, ""] : []),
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
  return [
    ...header(result, fresh),
    ...code(fresh.filter((f) => !isVulnerable(f))),
    ...dependencies(fresh.filter(isVulnerable)),
    ...incomplete(result),
  ].join("\n");
}
