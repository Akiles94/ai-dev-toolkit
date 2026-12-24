import type { Finding, ProjectContext } from "../findings/finding.ts";

export type Availability =
  | { available: true; version: string }
  | { available: false; reason: "not_installed" | "unsupported_version"; hint: string };

export interface ScanOptions {
  /** Absolute paths to scan. Empty means the whole project. */
  paths: string[];
  /** Hard timeout per scanner, milliseconds. */
  timeoutMs: number;
  /** Extra arguments for this scanner, from the config. */
  extraArgs: string[];
}

export interface RawResult {
  scannerId: string;
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut?: boolean;
  /**
   * The text of the files the output points at, by the path the output uses. `run` reads them so
   * that `normalize` can stay pure.
   */
  sources?: Record<string, string>;
}

export interface Scanner {
  readonly id: string;
  readonly displayName: string;
  /** Checks that the program exists in a supported version. Never installs it. */
  detect(ctx: ProjectContext): Promise<Availability>;
  run(ctx: ProjectContext, opts: ScanOptions): Promise<RawResult>;
  /** Pure: no filesystem, no network. Throws when the output cannot be read. */
  normalize(raw: RawResult, ctx: ProjectContext): Finding[];
  /** What the run could not cover although it succeeded, for the report. */
  note?(raw: RawResult): string | undefined;
  /**
   * The secret values the output revealed, so they can be removed from every finding of every
   * scanner before anything is shown or written.
   */
  secrets?(raw: RawResult): string[];
}
