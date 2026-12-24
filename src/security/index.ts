// The public API of the security product: `@akiles94/ai-dev-toolkit/security`.

export type { SecurityConfig } from "./config/security-settings.ts";
export {
  type Confidence,
  type Finding,
  getFindingsForPaths,
  type ProjectContext,
  type ScannerRun,
  type ScanResult,
  type Severity,
} from "./findings/finding.ts";
export { toMarkdown } from "./report/markdown.ts";
export { type SarifLog, toSarif } from "./report/sarif.ts";
export { type ScanApiOptions, scan } from "./scan/scan.ts";
