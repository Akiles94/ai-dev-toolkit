import { type ChildProcess, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { killTree } from "../../shared/process/process-tree.ts";
import type { ProjectContext } from "../findings/finding.ts";
import type { Availability, RawResult } from "./scanner.port.ts";

// How every scanner is run: as a separate program, never through a shell, never linked or shipped.

/** What a scanner may write to standard output before it is cut off as broken. */
const MAX_OUTPUT = 256 * 1024 * 1024;

const running = new Set<ChildProcess>();

/**
 * Scanners run in their own process group, so an interrupted scan has to stop them itself. Then the
 * signal is sent again: whoever else listens decides, and alone it ends the process as usual.
 */
function stopAll(signal: NodeJS.Signals): void {
  for (const child of running) killTree(child);
  process.off("SIGINT", stopAll);
  process.off("SIGTERM", stopAll);
  running.clear();
  process.kill(process.pid, signal);
}

function track(child: ChildProcess): () => void {
  if (running.size === 0) {
    process.on("SIGINT", stopAll);
    process.on("SIGTERM", stopAll);
  }
  running.add(child);
  return () => {
    running.delete(child);
    if (running.size > 0) return;
    process.off("SIGINT", stopAll);
    process.off("SIGTERM", stopAll);
  };
}

interface ToolOptions {
  cwd: string;
  timeoutMs: number;
  env?: Record<string, string>;
}

/** Runs a program to its end; `notFound` when it is not installed. */
export function runTool(
  command: string,
  args: readonly string[],
  { cwd, timeoutMs, env }: ToolOptions,
): Promise<Omit<RawResult, "scannerId" | "sources"> & { notFound?: boolean }> {
  const began = Date.now();
  return new Promise((done) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    const release = track(child);
    const out: Buffer[] = [];
    let size = 0;
    let stderr = "";
    let timedOut = false;
    child.stdout?.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) killTree(child);
      else out.push(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(-4000);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    const finish = (exitCode: number, notFound = false) => {
      clearTimeout(timer);
      release();
      const stdout = Buffer.concat(out).toString("utf8");
      const durationMs = Date.now() - began;
      done({ exitCode, stdout, stderr, durationMs, timedOut, notFound });
    };
    child.on("error", (error: NodeJS.ErrnoException) => {
      stderr = error.message;
      finish(-1, error.code === "ENOENT");
    });
    child.on("close", (code) => finish(code ?? -1));
  });
}

interface VersionRange {
  /** Oldest supported, inclusive. */
  min: readonly [number, number];
  /** First major version not supported yet. */
  below: number;
}

/** The first `x.y.z` in a `--version` output, when it is inside the range. */
export function supportedVersion(
  output: string,
  { min, below }: VersionRange,
): { version: string; supported: boolean } | undefined {
  const match = output.match(/(\d+)\.(\d+)\.\d+/);
  if (!match) return undefined;
  const [version, major = "0", minor = "0"] = match;
  const x = Number(major);
  const atLeast = x > min[0] || (x === min[0] && Number(minor) >= min[1]);
  return { version, supported: atLeast && x < below };
}

/** Looks a scanner up by asking for its version. */
export async function detectTool(
  ctx: ProjectContext,
  tool: {
    command: string;
    args: string[];
    range: VersionRange;
    install: string;
    env?: Record<string, string>;
  },
): Promise<Availability> {
  const { command, args, range, install, env } = tool;
  const result = await runTool(command, args, {
    cwd: ctx.root,
    timeoutMs: 60_000,
    ...(env && { env }),
  });
  if (result.notFound) return { available: false, reason: "not_installed", hint: install };
  const found = result.exitCode === 0 ? supportedVersion(result.stdout, range) : undefined;
  if (found?.supported) return { available: true, version: found.version };
  const wanted = `${range.min.join(".")} or newer, below ${range.below}.0`;
  const got = found ? `version ${found.version}` : "a version that cannot be read";
  return {
    available: false,
    reason: "unsupported_version",
    hint: `${command} reports ${got}; supported: ${wanted}. ${install}`,
  };
}

/** The text of each file a scanner's output points at. A file that cannot be read is left out. */
export async function readSources(
  root: string,
  paths: Iterable<string>,
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    [...new Set(paths)].map(async (path) => {
      const text = await readFile(resolve(root, path), "utf8").catch(() => undefined);
      return text === undefined ? [] : [[path, text] as const];
    }),
  );
  return Object.fromEntries(entries.flat());
}

/** A scanner's JSON report; anything else is an output this version of the adapter cannot read. */
export function parseReport(raw: RawResult): unknown {
  try {
    return JSON.parse(raw.stdout);
  } catch {
    throw new Error(`${raw.scannerId} did not print a JSON report`);
  }
}
