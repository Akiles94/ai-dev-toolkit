import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderName } from "../retro-sessions.ts";

/** Made-up text put in every message: none of it may ever reach an output. */
export const SENTINEL = "SENTINEL-conversation-text-7f3a";

/** One model reply in Claude Code's record format (2.1.x), with sentinel text in its content. */
export function reply(id: string, at: string, model: string, tokens: number[], branch = "feat/x") {
  const [fresh = 0, cacheRead = 0, cacheWrite = 0, output = 0] = tokens;
  return {
    type: "assistant",
    sessionId: "s1",
    version: "2.1.3",
    timestamp: at,
    gitBranch: branch,
    isSidechain: false,
    cwd: `/${SENTINEL}`,
    message: {
      id,
      model,
      role: "assistant",
      content: [{ type: "text", text: `${SENTINEL} reply` }],
      usage: {
        input_tokens: fresh,
        cache_read_input_tokens: cacheRead,
        cache_creation_input_tokens: cacheWrite,
        output_tokens: output,
      },
    },
  };
}

/** A user message: only text, which must never be read. */
export const userLine = (at: string) => ({
  type: "user",
  sessionId: "s1",
  timestamp: at,
  message: { role: "user", content: `${SENTINEL} please do it` },
});

/** The cumulative cost Claude Code records for a session. */
export const costLine = (total: number, byModel: Record<string, number>) => ({
  type: "cost-state",
  sessionId: "s1",
  totalCostUSD: total,
  modelUsage: Object.fromEntries(
    Object.entries(byModel).map(([m, usd]) => [m, { costUSD: usd, note: SENTINEL }]),
  ),
});

/** Writes `lines` as the record of `session` for the project at `path`; returns Claude's folder. */
export function writeRecord(
  path: string,
  session: string,
  lines: (object | string)[],
  dir = mkdtempSync(join(tmpdir(), "aidt-claude-")),
): string {
  const folder = join(dir, "projects", folderName(path));
  mkdirSync(folder, { recursive: true });
  const text = lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n");
  writeFileSync(join(folder, `${session}.jsonl`), `${text}\n`);
  return dir;
}
