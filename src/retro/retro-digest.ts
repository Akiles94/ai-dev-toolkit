import { estimateTokens } from "../shared/tokens/tokens.ts";
import type { DefectCost, TierAdvice } from "./retro-advice.ts";
import type { Corrections } from "./retro-corrections.ts";
import type { BlockCost } from "./retro-cost.ts";
import type { Records } from "./retro-records.ts";
import type { Shallow } from "./retro-shallow.ts";

/** A figure always says how many cases it comes from and where; under the minimum, no trend. */
interface Figure {
  name: string;
  n: number;
  source: string;
  /** Absent under the minimum number of cases: «not enough data». */
  value?: string;
  note?: string;
  /** The cases themselves, when there are too few for a trend. */
  cases?: string[];
}

interface Candidate {
  sha: string;
  subject: string;
  ageDays: number;
  lines: number;
  testTouched: boolean;
  chain: number;
  released: boolean;
  files: string[];
  /** The rules or lessons file that already named this code (R7). */
  lesson?: string;
}

interface TaskView {
  task: string;
  /** Review passes per section; «not available» when no guide records them. */
  passes: Record<string, number | "not available">;
  qaPasses: number | "not available";
  findings: Record<string, number>;
  cost: BlockCost;
}

export interface Digest {
  scope: { commits: number; since?: string; partial?: string };
  figures: Figure[];
  /** The heaviest candidates that fit in the budget; the rest are only counted in `more`. */
  candidates: Candidate[];
  more: number;
  chains: string[][];
  notTraceable: { sha: string; subject: string }[];
  /** `not available` when the project has no workflow records: git alone still gives a report. */
  tasks: TaskView[] | "not available";
  inProgress: string[];
  unreadable: string[];
  notes: string[];
  /** What a defect cost at the stage that caught it (R15); only with workflow records. */
  defectCosts?: DefectCost[];
  /** Tier changes, only with measured cost and results (R21). */
  advice?: TierAdvice[];
  /** Proposals the user rejected before, with their reason: not proposed again (R22). */
  rejected?: { id: string; reason: string; at: string }[];
  /** The lessons the history judged: «did not work» or «can be deleted» (R20). */
  lessons?: { id: string; verdict: string; why: string }[];
}

export interface DigestInput {
  commits: number;
  since?: string;
  shallow: Shallow;
  corrections: Corrections;
  lessons: { sha: string; lesson: string | undefined }[];
  records: Records;
  escaped: { section?: string; source: string }[];
  costs: Map<string, BlockCost>;
  minCases: number;
  digestBudget: number;
}

const short = (sha: string) => sha.slice(0, 7);
const pct = (k: number, n: number) => `${k} of ${n} (${Math.round((k / n) * 100)}%)`;

/** A figure over `cases`: the trend only from `minCases` cases on (R13). */
function figure(name: string, source: string, cases: string[], all: number, min: number): Figure {
  if (all >= min) return { name, n: all, source, value: pct(cases.length, all) };
  return {
    name,
    n: all,
    source,
    note: `${all} cases: not enough data for a trend`,
    cases: cases.map(short),
  };
}

function figures(input: DigestInput, view: Candidate[]): Figure[] {
  const n = view.length;
  const min = input.minCases;
  const git = "git history";
  const ages = view.map((c) => c.ageDays).sort((a, b) => a - b);
  const median = ages[Math.floor(ages.length / 2)];
  const list = [
    figure(
      "corrections without a test",
      git,
      shas(view, (c) => !c.testTouched),
      n,
      min,
    ),
    figure(
      "corrections in a chain",
      git,
      shas(view, (c) => c.chain > 1),
      n,
      min,
    ),
    figure(
      "corrections where a lesson existed",
      "rules and lessons files",
      shas(view, (c) => !!c.lesson),
      n,
      min,
    ),
  ];
  if (input.corrections.releases) {
    list.push(
      figure(
        "corrected lines that had reached a release",
        "git tags",
        shas(view, (c) => c.released),
        n,
        min,
      ),
    );
  }
  if (n >= min && median !== undefined) {
    list.push({ name: "median age of corrected lines", n, source: git, value: `${median} days` });
  }
  return list;
}

const shas = (view: Candidate[], keep: (c: Candidate) => boolean) =>
  view.filter(keep).map((c) => c.sha);

/** Heavier first: more lines, longer chains, released lines and no test weigh more. */
const weight = (c: Candidate) =>
  c.lines * c.chain * (c.released ? 2 : 1) * (c.testTouched ? 1 : 1.5);

function candidates(input: DigestInput): Candidate[] {
  const lessons = new Map(input.lessons.map((l) => [l.sha, l.lesson]));
  return input.corrections.candidates
    .map((c) => {
      const lesson = lessons.get(c.sha);
      return {
        sha: c.sha,
        subject: c.subject,
        ageDays: c.ageDays,
        lines: c.rewrites.reduce((total, r) => total + r.lines, 0),
        testTouched: c.testTouched,
        chain: c.chain,
        released: c.released,
        files: c.files,
        ...(lesson ? { lesson } : {}),
      };
    })
    .sort((a, b) => weight(b) - weight(a));
}

function tasks(input: DigestInput): TaskView[] | "not available" {
  const done = input.records.tasks.filter((t) => !t.inProgress);
  if (done.length === 0) return "not available";
  return done.map((t) => {
    const findings: Record<string, number> = {};
    for (const f of t.findings) {
      const key = `${f.by} ${f.severity ?? "unrated"}`;
      findings[key] = (findings[key] ?? 0) + 1;
    }
    const sections = new Set(t.sections.map((s) => s.id));
    const afterMerge = input.escaped.filter((e) => e.section && sections.has(e.section)).length;
    if (afterMerge > 0) findings["after-merge"] = afterMerge;
    return {
      task: t.task,
      passes: Object.fromEntries(t.sections.map((s) => [s.id, s.passes ?? "not available"])),
      qaPasses: t.qaPasses ?? "not available",
      findings,
      cost: input.costs.get(t.task) ?? {
        known: false,
        missing: "No session records for this block: cost and model unknown.",
      },
    };
  });
}

function partial(shallow: Shallow): string | undefined {
  if (!shallow.shallow) return undefined;
  const since = shallow.oldestAt
    ? new Date(shallow.oldestAt * 1000).toISOString().slice(0, 10)
    : "?";
  const missing = shallow.missingDays;
  const days =
    missing === undefined
      ? "some days"
      : missing === 0
        ? "older commits of its first day"
        : `the first ${missing} days`;
  return `Partial history: ${days} are missing; every total is since ${since}. Run aidt retro --unshallow to fetch it.`;
}

/** Everything the agent reads, counted by a script: the same history gives the same digest. */
export function buildDigest(input: DigestInput): Digest {
  const all = candidates(input);
  const missing = partial(input.shallow);
  const digest: Digest = {
    scope: {
      commits: input.commits,
      ...(input.since ? { since: input.since } : {}),
      ...(missing ? { partial: missing } : {}),
    },
    figures: figures(input, all),
    candidates: [],
    more: all.length,
    chains: input.corrections.chains.map((chain) => chain.map(short)),
    notTraceable: input.corrections.notTraceable.map((c) => ({ ...c, sha: short(c.sha) })),
    tasks: tasks(input),
    inProgress: input.records.tasks.filter((t) => t.inProgress).map((t) => t.task),
    unreadable: input.records.unreadable,
    notes: input.commits < 20 ? ["Under 20 commits: not enough history for trends."] : [],
  };
  return fitBudget(digest, all, input.digestBudget);
}

/** Adds candidates heaviest first while the digest stays within its budget (R30). */
function fitBudget(digest: Digest, all: Candidate[], budget: number): Digest {
  let size = estimateTokens(JSON.stringify(digest));
  for (const c of all) {
    const view = { ...c, sha: short(c.sha) };
    const cost = estimateTokens(JSON.stringify(view)) + 1;
    if (size + cost > budget) break;
    digest.candidates.push(view);
    size += cost;
  }
  digest.more = all.length - digest.candidates.length;
  return digest;
}
