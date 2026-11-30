import { classify } from "../shared/changes/changes.ts";
import { type AidtConfig, DEFAULT_CONFIG } from "../shared/config/config.ts";
import { GitError, git } from "../shared/git/git.ts";
import { fail, ok, type Result } from "../shared/result/result.ts";

/** Where some of a hunk's removed lines came from: the commit that wrote them. */
interface Origin {
  sha: string;
  /** Committer time of that commit, in epoch seconds. */
  writtenAt: number;
  lines: number;
  /** The commit is the edge of a shallow clone: the lines may be older than it says. */
  boundary: boolean;
}

/** One hunk of a commit. Never carries an author. */
interface Hunk {
  path: string;
  removed: number;
  added: number;
  /** False when `blame` could not trace the removed lines (they are then not guessed). */
  traced: boolean;
  origins: Origin[];
}

interface Commit {
  sha: string;
  /** Committer time, in epoch seconds. */
  committedAt: number;
  subject: string;
  testsTouched: boolean;
  /** More hunks than `maxHunks`: a bulk change, listed but not analysed. */
  bulk: boolean;
  hunks: Hunk[];
}

interface Tag {
  name: string;
  commit: string;
  at: number;
}

export interface History {
  commits: Commit[];
  tags: Tag[];
}

export interface HistoryOptions {
  maxHunks?: number;
  /** A `git tag --list` pattern; every tag when absent. */
  tagPattern?: string;
  config?: AidtConfig;
  /** Commits blamed at the same time. */
  parallel?: number;
  /** Only commits after this ref or date (`YYYY-MM-DD`); blame still reads the whole history. */
  since?: string;
}

/** `git log` arguments that keep only what came after `since`. */
const sinceArgs = (since?: string): string[] => {
  if (!since) return [];
  return /^\d{4}-\d{2}-\d{2}/.test(since) ? [`--since=${since}`] : [`${since}..HEAD`];
};

interface RawHunk {
  path: string;
  oldStart: number;
  oldCount: number;
  added: number;
}

interface RawCommit extends Omit<Commit, "hunks"> {
  raw: RawHunk[];
}

const DOCS = /\.(md|mdx|txt|rst|adoc)$/i;
const HEADER = /^[0-9a-f]{40} \d+ (\d+)/;

function kindOf(path: string, config: AidtConfig): "production" | "test" | "ignored" {
  if (DOCS.test(path)) return "ignored";
  const [file] = classify(
    [{ path, added: 1, deleted: 0, binary: false }],
    new Map([[path, 1]]),
    config,
  );
  if (file?.category === "test") return "test";
  return file?.category === "code" || file?.category === "config" ? "production" : "ignored";
}

const SKIP = "\0";

function parseCommit(line: string): RawCommit {
  const [sha = "", at = "0", ...subject] = line.slice(1).split("\t");
  const base = { sha, committedAt: Number(at), subject: subject.join("\t") };
  return { ...base, testsTouched: false, bulk: false, raw: [] };
}

function headerPath(line: string, prefix: RegExp): string {
  return line.slice(4).replace(/\t$/, "").replace(prefix, "");
}

/** The `+++` header: notes a touched test and returns the path blame will use, or SKIP. */
function pathToBlame(oldPath: string, line: string, commit: RawCommit, config: AidtConfig): string {
  const added = headerPath(line, /^b\//);
  const kind = kindOf(added === "/dev/null" ? oldPath : added, config);
  if (kind === "test") commit.testsTouched = true;
  if (kind !== "production") return SKIP;
  return oldPath === "/dev/null" ? added : oldPath;
}

function parseHunk(line: string, path: string): RawHunk | undefined {
  const m = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
  if (!m) return undefined;
  const count = (text: string | undefined) => (text === undefined ? 1 : Number(text));
  return { path, oldStart: Number(m[1]), oldCount: count(m[2]), added: count(m[3]) };
}

interface LogState {
  commits: RawCommit[];
  current?: RawCommit;
  path: string;
  inHunk: boolean;
}

function readLine(state: LogState, line: string, config: AidtConfig): void {
  if (line.startsWith("\u0001")) {
    state.current = parseCommit(line);
    state.commits.push(state.current);
    return;
  }
  if (!state.current) return;
  if (line.startsWith("diff --git ")) {
    state.inHunk = false;
    state.path = "";
  } else if (line.startsWith("@@ ")) {
    state.inHunk = true;
    const hunk = state.path === SKIP ? undefined : parseHunk(line, state.path);
    if (hunk) state.current.raw.push(hunk);
  } else if (state.inHunk) return;
  else if (line.startsWith("--- ")) state.path = headerPath(line, /^a\//);
  else if (line.startsWith("+++ "))
    state.path = pathToBlame(state.path, line, state.current, config);
}

/** Reads `git log -p -U0` once: each commit with the hunks of its non-excluded files. */
function parseLog(output: string, config: AidtConfig): RawCommit[] {
  const state: LogState = { commits: [], path: "", inHunk: false };
  for (const line of output.split("\n")) readLine(state, line, config);
  return state.commits;
}

/** Reads `git blame --porcelain` and counts, per hunk, the commits its lines come from. */
function parseBlame(output: string, hunks: RawHunk[]): Origin[][] {
  const info = new Map<string, { at: number; boundary: boolean }>();
  const found = hunks.map(() => new Map<string, number>());
  let last = { at: 0, boundary: false };
  for (const line of output.split("\n")) {
    const header = HEADER.exec(line);
    if (header) {
      const sha = line.slice(0, 40);
      last = info.get(sha) ?? { at: 0, boundary: false };
      info.set(sha, last);
      const finalLine = Number(header[1]);
      const hunk = hunks.findIndex(
        (h) => finalLine >= h.oldStart && finalLine < h.oldStart + h.oldCount,
      );
      const counts = found[hunk];
      counts?.set(sha, (counts.get(sha) ?? 0) + 1);
    } else if (line.startsWith("committer-time ")) last.at = Number(line.slice(15));
    else if (line === "boundary") last.boundary = true;
  }
  return found.map((counts) =>
    [...counts].map(([sha, lines]) => ({
      sha,
      writtenAt: info.get(sha)?.at ?? 0,
      lines,
      boundary: info.get(sha)?.boundary ?? false,
    })),
  );
}

/** Blames the removed lines of one file at the parent of `sha`, all its hunks in one `git blame`. */
async function blameFile(
  repo: string,
  sha: string,
  path: string,
  hunks: RawHunk[],
): Promise<Origin[][] | undefined> {
  const ranges = hunks
    .filter((h) => h.oldCount > 0)
    .flatMap((h) => ["-L", `${h.oldStart},+${h.oldCount}`]);
  if (ranges.length === 0) return hunks.map(() => []);
  try {
    return parseBlame(
      await git(repo, ["blame", "-w", "-M", "--porcelain", ...ranges, `${sha}^`, "--", path]),
      hunks,
    );
  } catch (error) {
    if (error instanceof GitError) return undefined;
    throw error;
  }
}

async function traceCommit(repo: string, raw: RawCommit, maxHunks: number): Promise<Commit> {
  const { raw: rawHunks, ...commit } = raw;
  if (rawHunks.length > maxHunks) return { ...commit, bulk: true, hunks: [] };
  const hunks: Hunk[] = [];
  for (const path of new Set(rawHunks.map((h) => h.path))) {
    const ofFile = rawHunks.filter((h) => h.path === path);
    const origins = await blameFile(repo, commit.sha, path, ofFile);
    for (const [i, h] of ofFile.entries()) {
      const traced = h.oldCount === 0 || origins !== undefined;
      hunks.push({
        path,
        removed: h.oldCount,
        added: h.added,
        traced,
        origins: origins?.[i] ?? [],
      });
    }
  }
  return { ...commit, hunks };
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) results[i] = await work(items[i] as T);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function readTags(repo: string, pattern?: string): Promise<Tag[]> {
  const format = "%(refname:short)\t%(*objectname)\t%(objectname)\t%(creatordate:unix)";
  const out = await git(repo, [
    "tag",
    "--list",
    ...(pattern ? [pattern] : []),
    `--format=${format}`,
  ]);
  return out
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [name = "", peeled = "", direct = "", at = "0"] = line.split("\t");
      return { name, commit: peeled || direct, at: Number(at) };
    });
}

/**
 * Reads the facts the retro analysis needs: non-merge commits with the hunks of their production
 * files, where each removed line came from (`blame`, ignoring whitespace and moved lines), the tags
 *. Tests, documentation, lockfiles and generated files are left out of the
 * hunks; a commit that touched a test only says so.
 */
export async function readHistory(
  repo: string,
  options: HistoryOptions = {},
): Promise<Result<History, string>> {
  const config = options.config ?? DEFAULT_CONFIG;
  try {
    const log = await git(repo, [
      "-c",
      "core.quotePath=false",
      "log",
      "--no-merges",
      "-M",
      "-p",
      "-U0",
      "--format=%x01%H%x09%ct%x09%s",
      ...sinceArgs(options.since),
    ]);
    const commits = await mapLimit(parseLog(log, config), options.parallel ?? 8, (raw) =>
      traceCommit(repo, raw, options.maxHunks ?? 200),
    );
    return ok({ commits, tags: await readTags(repo, options.tagPattern) });
  } catch (error) {
    if (error instanceof GitError) return fail(error.message);
    throw error;
  }
}
