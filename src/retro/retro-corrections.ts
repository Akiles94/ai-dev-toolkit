import type { History } from "./retro-history.ts";

const DAY = 86_400;

/** Lines of an earlier commit that a correction rewrote. */
interface Rewrite {
  sha: string;
  lines: number;
  writtenAt: number;
  ageDays: number;
}

/** A commit that looks like a correction. Carries no author, only what the history says. */
interface Correction {
  sha: string;
  subject: string;
  committedAt: number;
  /** The subject says `fix`: a hint that sorts the candidates, never a condition. */
  hint: boolean;
  /** Whole days the corrected lines had lived (the commit that wrote most of them). */
  ageDays: number;
  testTouched: boolean;
  /** The production files it changed. */
  files: string[];
  /** The corrected lines were already in a release when they were rewritten. */
  released: boolean;
  /** 1 for a plain correction; n when it corrects a correction that is itself the (n-1)th. */
  chain: number;
  rewrites: Rewrite[];
}

export interface Corrections {
  candidates: Correction[];
  /** Chains of two or more corrections, each from the first to the last. */
  chains: string[][];
  /** `fix` commits that only add lines (or could not be traced): counted, never guessed. */
  notTraceable: { sha: string; subject: string }[];
  /** Commits with too many hunks: listed, not analysed. */
  bulk: string[];
  /** False when the repository has no release tags. */
  releases: boolean;
}

export interface CorrectionOptions {
  /** Rewriting lines younger than this many days makes a commit a candidate. */
  recentDays?: number;
}

const FIX = /^\s*fix\b/i;

/**
 * Releases are the tags. Without ancestry in the facts, lines count as released when a tag
 * points at the commit that wrote them, or was created between that commit and the correction.
 */
function wasReleased(history: History, writtenSha: string, writtenAt: number, until: number) {
  return history.tags.some((t) => t.commit === writtenSha || (t.at >= writtenAt && t.at <= until));
}

/** From S1's facts: who rewrites whom, how old the lines were, chains and the untraceable. */
export function findCorrections(history: History, options: CorrectionOptions = {}): Corrections {
  const recent = (options.recentDays ?? 14) * DAY;
  const found = new Map<string, Correction>();
  const notTraceable: Corrections["notTraceable"] = [];
  const bulk: string[] = [];

  // `git log` lists newest first: walk oldest first so a correction's origins are already known.
  for (const commit of [...history.commits].reverse()) {
    if (commit.bulk) {
      bulk.push(commit.sha);
      continue;
    }
    const hint = FIX.test(commit.subject);
    const origins = commit.hunks.filter((h) => h.traced).flatMap((h) => h.origins);
    if (origins.length === 0) {
      // A `fix` with no production line to trace (only adds, or only documents and prompts) is
      // counted apart, never dropped (R4).
      if (hint) {
        notTraceable.push({ sha: commit.sha, subject: commit.subject });
      }
      continue;
    }
    const rewrites = mergeOrigins(origins, commit.committedAt);
    const released = rewrites.some((r) =>
      wasReleased(history, r.sha, r.writtenAt, commit.committedAt),
    );
    if (!released && !origins.some((o) => commit.committedAt - o.writtenAt < recent)) continue;
    const links = hint ? linked(rewrites, found) : [];
    const chain = 1 + Math.max(0, ...links.map((r) => found.get(r.sha)?.chain ?? 0));
    found.set(commit.sha, {
      sha: commit.sha,
      subject: commit.subject,
      committedAt: commit.committedAt,
      hint,
      ageDays: rewrites[0]?.ageDays ?? 0,
      testTouched: commit.testsTouched,
      files: [...new Set(commit.hunks.map((h) => h.path))],
      released,
      chain,
      rewrites,
    });
  }
  return {
    candidates: [...found.values()].sort(
      (a, b) => Number(b.hint) - Number(a.hint) || b.committedAt - a.committedAt,
    ),
    chains: chainsOf(found),
    notTraceable,
    bulk,
    releases: history.tags.length > 0,
  };
}

/** One entry per commit whose lines were rewritten, the one with most lines first. */
function mergeOrigins(
  origins: { sha: string; writtenAt: number; lines: number }[],
  at: number,
): Rewrite[] {
  const bySha = new Map<string, Rewrite>();
  for (const o of origins) {
    const known = bySha.get(o.sha);
    if (known) known.lines += o.lines;
    else
      bySha.set(o.sha, {
        sha: o.sha,
        lines: o.lines,
        writtenAt: o.writtenAt,
        ageDays: Math.floor((at - o.writtenAt) / DAY),
      });
  }
  return [...bySha.values()].sort((a, b) => b.lines - a.lines);
}

/**
 * The rewrites that link a chain: lines another `fix` wrote. Here, and only here, the subject is a
 * condition: rewriting the same day's lines is how a block is built, and without the subject that
 * looks the same as one fix correcting another. Candidates never depend on it (R2).
 */
const linked = (rewrites: Rewrite[], found: Map<string, Correction>) =>
  rewrites.filter((r) => found.get(r.sha)?.hint);

/** The longest path of corrections ending at each correction that nothing corrects later. */
function chainsOf(found: Map<string, Correction>): string[][] {
  const corrected = new Set(
    [...found.values()].flatMap((c) => (c.hint ? linked(c.rewrites, found) : []).map((r) => r.sha)),
  );
  const pathTo = (c: Correction): string[] => {
    const before = (c.hint ? linked(c.rewrites, found) : [])
      .map((r) => found.get(r.sha))
      .filter((p): p is Correction => p !== undefined)
      .map(pathTo)
      .sort((a, b) => b.length - a.length)[0];
    return [...(before ?? []), c.sha];
  };
  return [...found.values()]
    .filter((c) => !corrected.has(c.sha))
    .map(pathTo)
    .filter((path) => path.length > 1);
}
