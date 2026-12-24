import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { UsageError } from "../cli/cli-context.ts";
import type { Result } from "../result/result.ts";

/**
 * Reads a JSON file an agent wrote and checks it with `parse`; every problem is a usage error that
 * names the file, so the agent knows what to fix.
 */
export async function readJsonFile<T>(
  root: string,
  path: string,
  what: string,
  parse: (raw: unknown) => Result<T, string[]>,
): Promise<T> {
  const raw = await readFile(resolve(root, path), "utf8").catch(() => {
    throw new UsageError(`No ${what} at ${path}.`);
  });
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new UsageError(`${path} is not valid JSON: ${(error as Error).message}`);
  }
  const parsed = parse(json);
  if (!parsed.ok)
    throw new UsageError(`${path} is not a valid ${what}:\n  ${parsed.error.join("\n  ")}`);
  return parsed.value;
}
