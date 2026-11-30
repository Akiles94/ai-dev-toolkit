import { createReadStream } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { git } from "../shared/git/git.ts";

/** The four token counts Claude Code records for each model reply. */
export interface Tokens {
  fresh: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** One model reply: only counts, the model, the branch and the time. Never its text. */
interface SessionMessage {
  at: number;
  model: string;
  branch?: string;
  sidechain: boolean;
  tokens: Tokens;
}

/** One Claude Code session of this repository, as far as its record says. */
export interface Session {
  id: string;
  /** The Claude Code version that wrote the record: the format it is in. */
  format?: string;
  messages: SessionMessage[];
  /** The last cost Claude Code recorded (cumulative); `undefined` when it recorded none. */
  cost?: { totalUSD: number; byModel: Record<string, number> };
}

export type SessionRecords =
  | { found: true; folders: string[]; sessions: Session[]; unreadable: number }
  | { found: false; missing: string };

export interface SessionOptions {
  /** Claude Code's folder; defaults to `CLAUDE_CONFIG_DIR` or `~/.claude`. */
  dir?: string;
}

/** Claude Code names a project's folder after its path, every other character turned into `-`. */
export const folderName = (path: string): string => path.replace(/[^a-zA-Z0-9]/g, "-");

/** The repository and its worktrees: the only folders whose records are read. */
async function worktrees(root: string): Promise<string[]> {
  const out = await git(root, ["worktree", "list", "--porcelain"]).catch(() => "");
  const paths = out
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  return [...new Set([root, ...paths])];
}

/**
 * Reads this repository's Claude Code records. Only the folders named after the repository and
 * its worktrees are opened, and only counts, models, times and branches are kept.
 */
export async function readSessions(
  root: string,
  options: SessionOptions = {},
): Promise<SessionRecords> {
  const base = options.dir ?? process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  const projects = join(base, "projects");
  const reader = new RecordReader();
  const folders: string[] = [];
  for (const path of await worktrees(root)) {
    const folder = join(projects, folderName(path));
    const files = await readdir(folder, { recursive: true }).catch(() => undefined);
    if (!files) continue;
    folders.push(folder);
    for (const file of files.filter((f) => f.endsWith(".jsonl")).sort()) {
      await reader.readFile(join(folder, file));
    }
  }
  const sessions = reader.result();
  if (sessions.length === 0) {
    return {
      found: false,
      missing: `No Claude Code session records for this repository under ${projects}: cost and model unknown.`,
    };
  }
  return { found: true, folders, sessions, unreadable: reader.unreadable };
}

type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => typeof value === "object" && value !== null;
const num = (value: unknown): number => (typeof value === "number" ? value : 0);
const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** Collects sessions line by line, copying only the allowed fields out of each line. */
class RecordReader {
  readonly sessions = new Map<string, { session: Session; replies: Map<string, SessionMessage> }>();
  unreadable = 0;

  async readFile(path: string): Promise<void> {
    const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
    const fallbackId = path.replace(/^.*[\\/]/, "").replace(/\.jsonl$/, "");
    for await (const line of lines) {
      if (line.trim() !== "") this.readLine(line, fallbackId);
    }
  }

  private readLine(line: string, fallbackId: string): void {
    let raw: unknown;
    try {
      raw = JSON.parse(line);
    } catch {
      this.unreadable++;
      return;
    }
    if (!isObject(raw)) {
      this.unreadable++;
      return;
    }
    const entry = this.entry(str(raw.sessionId) ?? fallbackId);
    const format = str(raw.version);
    if (format && !entry.session.format) entry.session.format = format;
    if (raw.type === "cost-state") this.readCost(entry.session, raw);
    else this.readReply(entry.replies, raw);
  }

  private entry(id: string) {
    let entry = this.sessions.get(id);
    if (!entry) {
      entry = { session: { id, messages: [] }, replies: new Map() };
      this.sessions.set(id, entry);
    }
    return entry;
  }

  /** `cost-state` is cumulative: the last one read is the session's total. */
  private readCost(session: Session, raw: Raw): void {
    const byModel: Record<string, number> = {};
    const usage = isObject(raw.modelUsage) ? raw.modelUsage : {};
    for (const [model, value] of Object.entries(usage)) {
      if (isObject(value)) byModel[model] = num(value.costUSD);
    }
    session.cost = { totalUSD: num(raw.totalCostUSD), byModel };
  }

  /** A reply split into several lines repeats its usage: the last line of each id is kept. */
  private readReply(replies: Map<string, SessionMessage>, raw: Raw): void {
    const message = isObject(raw.message) ? raw.message : undefined;
    const model = str(message?.model);
    const usage = isObject(message?.usage) ? message.usage : undefined;
    const at = Date.parse(str(raw.timestamp) ?? "");
    if (!model || model === "<synthetic>" || !usage || Number.isNaN(at)) return;
    const branch = str(raw.gitBranch);
    replies.set(str(message?.id) ?? `#${replies.size}`, {
      at: Math.floor(at / 1000),
      model,
      ...(branch ? { branch } : {}),
      sidechain: raw.isSidechain === true,
      tokens: {
        fresh: num(usage.input_tokens),
        cacheRead: num(usage.cache_read_input_tokens),
        cacheWrite: num(usage.cache_creation_input_tokens),
        output: num(usage.output_tokens),
      },
    });
  }

  result(): Session[] {
    return [...this.sessions.values()]
      .map(({ session, replies }) => ({
        ...session,
        messages: [...replies.values()].sort((a, b) => a.at - b.at),
      }))
      .filter((s) => s.messages.length > 0 || s.cost !== undefined);
  }
}
