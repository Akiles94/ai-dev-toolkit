import { readFileSync } from "node:fs";
import type { RawResult } from "../scanner.port.ts";

/** A recorded scanner run: what it printed, and the files its output points at. */
export function golden(name: string, scannerId: string): RawResult {
  const file = readFileSync(new URL(`./${name}.json`, import.meta.url), "utf8");
  const { stdout, sources } = JSON.parse(file);
  return {
    scannerId,
    exitCode: 0,
    stdout: JSON.stringify(stdout),
    stderr: "",
    durationMs: 1,
    ...(sources && { sources }),
  };
}

export const CTX = { root: "/repo" };
