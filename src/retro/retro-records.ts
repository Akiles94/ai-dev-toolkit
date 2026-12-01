import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { git } from "../shared/git/git.ts";
import type { StepState, TaskState } from "../shared/task/task-state.ts";
import type { Corrections } from "./retro-corrections.ts";

type Severity = "high" | "medium" | "note";
/** Who caught a defect. The user's catches are in no record, so they are never counted. */
type Stage = "reviewer" | "qa" | "after-merge";

interface Finding {
  by: Stage;
  /** The task whose passed section it corrects (section ids repeat across tasks). */
  task?: string;
  /** `undefined` for a correction found after the merge: nothing rated it. */
  severity?: Severity;
  section?: string;
  /** The guide or report it is in, or the correcting commit. */
  source: string;
}

interface SectionRecord {
  id: string;
  verdict?: string;
  commit?: string;
  /** Review passes; `undefined` when the task has no review guide for it («not available»). */
  passes?: number;
}

interface TaskRecord {
  task: string;
  branch: string;
  /** Not delivered yet: listed, and left out of its block's figures. */
  inProgress: boolean;
  sections: SectionRecord[];
  steps: StepState[];
  /** The spec or plan changed after its approval: the refiner's or planner's output was corrected. */
  revised: { spec: boolean; plan: boolean };
  /** QA passes; `undefined` without a `qa/` folder («not available», never 0). */
  qaPasses?: number;
  findings: Finding[];
}

export interface Records {
  tasks: TaskRecord[];
  /** Files that did not parse: listed, never skipped silently. */
  unreadable: string[];
}

const SEVERITY: Record<string, Severity> = { "🔴": "high", "🟡": "medium", ℹ: "note" };
const DONE = new Set(["review", "deliver", "done"]);

const read = (path: string) => readFile(path, "utf8").catch(() => undefined);
const list = (path: string) => readdir(path).catch(() => undefined);

/** The `## Findings` part of a section guide, up to the next `## ` heading. */
function findingsPart(guide: string): string {
  const start = guide.indexOf("\n## Findings");
  if (start < 0) return "";
  const end = guide.indexOf("\n## ", start + 1);
  return guide.slice(start, end < 0 ? undefined : end);
}

function severityOf(mark: string): Severity | undefined {
  return SEVERITY[mark.startsWith("ℹ") ? "ℹ" : mark];
}

/** One review pass per commit that changed the guide; a guide not committed yet is one. */
async function passesOf(root: string, path: string): Promise<number> {
  const log = await git(root, ["log", "--format=%h", "--", path]).catch(() => "");
  return Math.max(1, log.split("\n").filter(Boolean).length);
}

async function readGuides(root: string, dir: string, record: TaskRecord, unreadable: string[]) {
  const files = await list(join(root, dir, "review"));
  if (!files) return;
  for (const file of files.filter((f) => /^s\d+.*\.md$/i.test(f)).sort()) {
    const path = join(dir, "review", file);
    const guide = (await read(join(root, path))) ?? "";
    const id = /^#\s+(S\d+[a-z]?)\b/m.exec(guide)?.[1];
    const verdict = /Verdict:\s*\**(PASS|FAIL)/.exec(guide)?.[1];
    if (!id || !verdict) {
      unreadable.push(path);
      continue;
    }
    const section = record.sections.find((s) => s.id === id);
    if (section) section.passes = await passesOf(root, path);
    for (const m of findingsPart(guide).matchAll(/^###\s+(🔴|🟡|ℹ️?)/gmu)) {
      const severity = severityOf(m[1] ?? "");
      record.findings.push({
        by: "reviewer",
        section: id,
        source: path,
        ...(severity && { severity }),
      });
    }
  }
}

async function readQa(root: string, dir: string, record: TaskRecord, unreadable: string[]) {
  const files = await list(join(root, dir, "qa"));
  if (!files) return;
  let passes = 0;
  for (const file of files.filter((f) => f.endsWith(".md")).sort()) {
    const path = join(dir, "qa", file);
    const report = (await read(join(root, path))) ?? "";
    if (!/^#\s+QA\b/m.test(report)) {
      unreadable.push(path);
      continue;
    }
    passes++;
    for (const m of report.matchAll(/^\|\s*QA-\d+\s*\|\s*(🔴|🟡|ℹ️?)/gmu)) {
      const severity = severityOf(m[1] ?? "");
      record.findings.push({ by: "qa", source: path, ...(severity && { severity }) });
    }
  }
  record.qaPasses = passes;
}

const approvals = (state: TaskState) => (state.approvals ?? {}) as { spec?: string; plan?: string };

/** Whether the file changed again after the commit that recorded its approval. */
async function changedAfter(root: string, path: string, approved?: string): Promise<boolean> {
  if (!approved) return false;
  const log = await git(root, ["log", "--format=%ct", "--", path]).catch(() => "");
  const at = Date.parse(approved) / 1000;
  return log.split("\n").filter((t) => t && Number(t) > at).length > 1;
}

async function readTask(root: string, task: string, unreadable: string[]) {
  const dir = join(".aidt", "tasks", task);
  const raw = await read(join(root, dir, "state.json"));
  // A file, or a folder without a state, is not a workflow task: not available, not unreadable.
  if (raw === undefined) return undefined;
  let state: TaskState;
  try {
    state = JSON.parse(raw) as TaskState;
  } catch {
    unreadable.push(join(dir, "state.json"));
    return undefined;
  }
  const record: TaskRecord = {
    task,
    branch: state.branch,
    inProgress: !DONE.has(state.phase),
    sections: (state.sections ?? []).map((s) => ({
      id: s.id,
      ...(s.verdict && { verdict: s.verdict }),
      ...(s.commit && { commit: s.commit }),
    })),
    steps: state.steps ?? [],
    revised: {
      spec: await changedAfter(root, join(dir, "spec.md"), approvals(state).spec),
      plan: await changedAfter(root, join(dir, "plan.md"), approvals(state).plan),
    },
    findings: [],
  };
  await readGuides(root, dir, record, unreadable);
  await readQa(root, dir, record, unreadable);
  return record;
}

/** The workflow's records, task by task. A project without them gets no tasks, not zeros (R6). */
export async function readRecords(root: string): Promise<Records> {
  const unreadable: string[] = [];
  const tasks: TaskRecord[] = [];
  for (const task of ((await list(join(root, ".aidt", "tasks"))) ?? []).sort()) {
    const record = await readTask(root, task, unreadable);
    if (record) tasks.push(record);
  }
  return { tasks, unreadable };
}

/** A correction that rewrote code a reviewer passed escaped the review: found after the merge. */
export function escaped(records: Records, corrections: Corrections): Finding[] {
  const passed = records.tasks.flatMap((t) =>
    t.sections.filter((s) => s.verdict === "PASS" && s.commit).map((s) => ({ ...s, task: t })),
  );
  // A section of a later task fixes what a stage caught (a QA finding): it did not escape.
  const sectionCommits = records.tasks.flatMap((t) => t.sections.map((s) => s.commit ?? "-"));
  const found: Finding[] = [];
  for (const c of corrections.candidates) {
    if (sectionCommits.some((commit) => c.sha.startsWith(commit))) continue;
    const hit = passed.find((s) => c.rewrites.some((r) => r.sha.startsWith(s.commit ?? "-")));
    if (hit) found.push({ by: "after-merge", task: hit.task.task, section: hit.id, source: c.sha });
  }
  return found;
}

const RULES = ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"];
/** A path a lesson cites: two segments or more, or a file name with an extension. */
const CITED = /`([\w.@-]+(?:\/[\w.@-]+)+\/?|[\w-]+\.[a-z]{1,5})`/g;

/** The rules and lessons files and the paths each one cites. */
async function lessonFiles(root: string): Promise<{ file: string; cites: string[] }[]> {
  const top = ((await list(root)) ?? []).filter((f) => /gotcha|lesson/i.test(f));
  const docs = ((await list(join(root, "docs"))) ?? [])
    .filter((f) => /gotcha|lesson/i.test(f))
    .map((f) => `docs/${f}`);
  const layer = ((await list(join(root, ".aidt", "lessons"))) ?? []).map(
    (f) => `.aidt/lessons/${f}`,
  );
  const out: { file: string; cites: string[] }[] = [];
  for (const file of [...RULES, ...top, ...docs, ...layer]) {
    const text = await read(join(root, file));
    if (!text) continue;
    const applies = [...text.matchAll(/^-\s*Applies to:\s*(.+)$/gim)].flatMap((m) =>
      (m[1] ?? "").split(",").map((p) => p.trim().replace(/^`|`$/g, "")),
    );
    out.push({ file, cites: [...[...text.matchAll(CITED)].map((m) => m[1] ?? ""), ...applies] });
  }
  return out;
}

const covers = (cite: string, file: string) =>
  file === cite ||
  file.startsWith(cite.endsWith("/") ? cite : `${cite}/`) ||
  file.endsWith(`/${cite}`);

/** For each correction, the lesson that already named its code (R7), or none. */
export async function lessonsCovering(root: string, corrections: Corrections) {
  const lessons = await lessonFiles(root);
  return corrections.candidates.map((c) => {
    const lesson = lessons.find((l) =>
      l.cites.some((cite) => c.files.some((f) => covers(cite, f))),
    );
    return { sha: c.sha, lesson: lesson?.file };
  });
}
