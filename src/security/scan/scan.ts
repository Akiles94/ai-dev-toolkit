import { join } from "node:path";
import { UsageError } from "../../shared/cli/cli-context.ts";
import { projectFiles } from "../../shared/git/git.ts";
import {
  resolveSettings,
  type SecurityConfig,
  type SecuritySettings,
} from "../config/security-settings.ts";
import type { ProjectContext, ScanResult } from "../findings/finding.ts";
import { applyBaseline, readBaseline } from "../gate/baseline.ts";
import { type RegisteredScanner, registeredScanners } from "../scanners/registry.ts";
import type { Availability } from "../scanners/scanner.port.ts";
import { changedBase, changedFiles } from "./changed-files.ts";
import { collect } from "./collect.ts";
import { isSelected } from "./file-filter.ts";
import { runScanner } from "./run-scanner.ts";

export interface ScanApiOptions {
  /** The repository to scan: its root folder. */
  root: string;
  config?: SecurityConfig | Record<string, unknown>;
  /** Only the files changed since `base`; dependencies are scanned whole all the same. */
  changedOnly?: boolean;
  base?: string | undefined;
  /** The scanners to use instead of the registered ones. */
  scanners?: RegisteredScanner[];
}

/** The settings of a project, or a usage error that lists every mistake. */
export function settingsOf(config: Record<string, unknown>): SecuritySettings {
  const settings = resolveSettings(config);
  if (settings.ok) return settings.value;
  throw new UsageError(`.aidt/config.json:\n  ${settings.error.join("\n  ")}`);
}

/** Runs `work` over `items`, at most `limit` at a time, keeping their order. */
async function pooled<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function changedScope(options: ScanApiOptions, settings: SecuritySettings) {
  if (!options.changedOnly) return undefined;
  const base = await changedBase(options.root, options.base ?? settings.base);
  const files = (await changedFiles(options.root, base)).filter((path) =>
    isSelected(path, settings.include, settings.exclude),
  );
  return { base, files };
}

/** Each scanner that is not turned off, looked up once. */
async function lookUp(entries: readonly RegisteredScanner[], ctx: ProjectContext) {
  const found = new Map<RegisteredScanner, Availability>();
  await Promise.all(
    entries
      .filter((entry) => !entry.off)
      .map(async (entry) => found.set(entry, await entry.scanner.detect(ctx))),
  );
  return found;
}

/** Runs every scanner, merges what they report and marks what the baseline accepts. */
export async function scan(options: ScanApiOptions): Promise<ScanResult> {
  const began = Date.now();
  const { root } = options;
  const settings = settingsOf({ ...options.config });
  const baseline = await readBaseline(root, settings.baselinePath);
  const changed = await changedScope(options, settings);
  const ctx = { root };
  const entries = options.scanners ?? registeredScanners(settings);
  const found = await lookUp(entries, ctx);
  const noFiles = changed?.files.length === 0;
  const paths = changed?.files.map((path) => join(root, path)) ?? [];
  const outcomes = await pooled(entries, settings.concurrency, (entry) =>
    runScanner(
      entry,
      ctx,
      found.get(entry),
      { paths: entry.wholeProject ? [] : paths, timeoutMs: settings.timeoutMs },
      noFiles && !entry.wholeProject ? "no relevant changes" : undefined,
    ),
  );
  const { findings, scanners } = collect(outcomes, {
    project: new Set(await projectFiles(root)),
    changed: changed && new Set(changed.files),
    include: settings.include,
    // The reports quote findings: scanning them would report the reports.
    exclude: [...settings.exclude, `${settings.reportDir}/**`],
  });
  const marked = applyBaseline(findings, baseline);
  return {
    findings: marked,
    scanners,
    baseline: {
      used: baseline !== undefined,
      ...(baseline && { path: settings.baselinePath }),
      suppressed: marked.filter((f) => f.suppressed).length,
    },
    scope: {
      changedOnly: changed !== undefined,
      ...(changed && { base: changed.base }),
      nothingToScan: noFiles && [...found.values()].some((a) => a.available),
    },
    startedAt: new Date(began).toISOString(),
    durationMs: Date.now() - began,
  };
}
