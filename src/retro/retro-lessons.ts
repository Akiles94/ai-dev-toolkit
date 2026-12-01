import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fail, ok, type Result } from "../shared/result/result.ts";
import { estimateTokens } from "../shared/tokens/tokens.ts";

export const STAGES = ["refine", "plan", "build", "review", "qa"];
const DIR = ".aidt/lessons";
const GENERAL = "general.md";

/** One lesson of the layer: what it says, where it applies and how to tell it worked (R19). */
interface Lesson {
  id: string;
  file: string;
  stages: string[];
  /** Files or folders it is about; empty in `general.md`. */
  paths: string[];
  evidence: string[];
  date: string;
  workedIf: string;
  /** The mechanical check that covers it, if one exists. */
  check?: string;
  text: string;
}

interface Layer {
  lessons: Lesson[];
  /** Entries that miss a field, as `file: entry: missing x`. */
  problems: string[];
}

const list = (value = "") =>
  value
    .split(",")
    .map((item) => item.trim().replace(/^`|`$/g, ""))
    .filter(Boolean);

function parseEntry(file: string, entry: string): { lesson?: Lesson; problems: string[] } {
  const [heading = "", ...rest] = entry.split("\n");
  const id = /^([\w-]+)\s+·/.exec(heading.trim())?.[1];
  const field = (key: string) =>
    new RegExp(`^-\\s*${key}:\\s*(.+)$`, "im").exec(rest.join("\n"))?.[1]?.trim();
  const values = {
    id,
    stages: list(field("Stages")).filter((s) => STAGES.includes(s)),
    paths: list(field("Applies to")),
    evidence: list(field("Evidence")),
    date: field("Date"),
    workedIf: field("Worked if"),
  };
  const missing = Object.entries(values)
    .filter(([key, v]) =>
      Array.isArray(v) ? v.length === 0 && (key !== "paths" || file !== GENERAL) : !v,
    )
    .map(([key]) => key);
  if (missing.length > 0) {
    return { problems: [`${DIR}/${file}: ${id ?? heading.trim()}: missing ${missing.join(", ")}`] };
  }
  const check = field("Check");
  const lesson = { ...values, file, text: `## ${entry.trim()}`, ...(check ? { check } : {}) };
  return { lesson: lesson as Lesson, problems: [] };
}

/** Reads `.aidt/lessons/*.md`: one file per code area, plus `general.md`. */
export async function readLayer(root: string): Promise<Layer> {
  const files = (await readdir(join(root, DIR)).catch(() => [] as string[])).filter((f) =>
    f.endsWith(".md"),
  );
  const layer: Layer = { lessons: [], problems: [] };
  for (const file of files.sort()) {
    const text = await readFile(join(root, DIR, file), "utf8");
    for (const entry of text.split(/^## /m).slice(1)) {
      const { lesson, problems } = parseEntry(file, entry);
      if (lesson) layer.lessons.push(lesson);
      layer.problems.push(...problems);
    }
  }
  return layer;
}

const related = (a: string, b: string) => {
  const [x, y] = [a.replace(/\/$/, ""), b.replace(/\/$/, "")];
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
};

/** The lessons a stage loads for the files a task touches, area first, within the budget (R18). */
export function select(layer: Layer, stage: string, files: string[], budget: number) {
  const area = layer.lessons.filter(
    (l) => l.file !== GENERAL && l.paths.some((p) => files.some((f) => related(p, f))),
  );
  const general = layer.lessons.filter((l) => l.file === GENERAL);
  const wanted = [...area, ...general].filter((l) => l.stages.includes(stage));
  const loaded: Lesson[] = [];
  let tokens = 0;
  for (const lesson of wanted) {
    const size = estimateTokens(lesson.text);
    if (tokens + size > budget) break;
    loaded.push(lesson);
    tokens += size;
  }
  return { loaded, over: wanted.length - loaded.length, tokens };
}

/** `--check`: every entry complete, and no area's load for a stage over the budget (R19). */
export function checkLayer(layer: Layer, budget: number): string[] {
  const problems = [...layer.problems];
  const areas = new Set(layer.lessons.filter((l) => l.file !== GENERAL).map((l) => l.file));
  for (const stage of STAGES) {
    for (const area of [...areas, GENERAL]) {
      const load = layer.lessons.filter(
        (l) => (l.file === area || l.file === GENERAL) && l.stages.includes(stage),
      );
      const tokens = load.reduce((total, l) => total + estimateTokens(l.text), 0);
      if (tokens > budget) {
        problems.push(`${DIR}/${area} at ${stage}: ${tokens} tokens over the budget of ${budget}`);
      }
    }
  }
  return problems;
}

const AGENT_STAGES: Record<string, string> = {
  refiner: "refine",
  planner: "plan",
  builder: "build",
  reviewer: "review",
  qa: "qa",
};

/** An installed agent that no longer calls `aidt retro lessons <its stage>` never reads its lessons. */
export async function checkAgents(root: string): Promise<string[]> {
  const problems: string[] = [];
  for (const [agent, stage] of Object.entries(AGENT_STAGES)) {
    const text = await readFile(join(root, ".aidt/agents", `${agent}.md`), "utf8").catch(() => "");
    if (text && !text.includes(`aidt retro lessons ${stage}`)) {
      problems.push(`.aidt/agents/${agent}.md: no longer runs "aidt retro lessons ${stage}"`);
    }
  }
  return problems;
}

interface Judgment {
  id: string;
  verdict: "did not work" | "can be deleted";
  why: string;
}

/**
 * The next retro judges each lesson (R20): its mistake came back on its code after its date →
 * «did not work»; quiet over `quietBlocks` closed retros and covered by a check → «can be deleted».
 */
export function judge(
  layer: Layer,
  corrections: { sha: string; committedAt: number; files: string[] }[],
  retros: { at: string }[],
  quietBlocks: number,
): Judgment[] {
  const out: Judgment[] = [];
  for (const lesson of layer.lessons) {
    const since = Date.parse(lesson.date) / 1000;
    const back = corrections.find(
      (c) => c.committedAt > since && c.files.some((f) => lesson.paths.some((p) => related(p, f))),
    );
    if (back) {
      const when = new Date(back.committedAt * 1000).toISOString().slice(0, 10);
      const why = `added on ${lesson.date}, the mistake came back on ${when} (${back.sha.slice(0, 7)}): make it a mechanical check or move it to an earlier stage`;
      out.push({ id: lesson.id, verdict: "did not work", why });
      continue;
    }
    const quiet = retros.filter((r) => Date.parse(r.at) / 1000 > since).length;
    if (quiet >= quietBlocks && lesson.check) {
      const why = `quiet for ${quiet} retros and covered by ${lesson.check}: delete the text`;
      out.push({ id: lesson.id, verdict: "can be deleted", why });
    }
  }
  return out;
}

const CODE = /`|=>|\(\)|[{};]|\b(?:const|let|function|import|return)\b/;
const PATH =
  /(?:^|\s)[\w.-]+\/[\w./-]*|\b[\w-]+\.(?:ts|tsx|js|jsx|py|go|rb|java|cs|md|json|ya?ml)\b/;

/** A general lesson as the draft of a toolkit issue; refused if it names the project (R23). */
export function draftIssue(lesson: string, names: string[]): Result<string, string[]> {
  const problems: string[] = [];
  if (PATH.test(lesson)) problems.push("it holds a path");
  if (CODE.test(lesson)) problems.push("it holds code");
  const named = names.filter((n) => n.length > 2 && lesson.toLowerCase().includes(n.toLowerCase()));
  if (named.length > 0) problems.push("it names the project or a person");
  if (problems.length > 0) return fail(problems);
  return ok(
    [
      "Draft of an issue for ai-dev-toolkit (not sent: open it yourself if you agree):",
      "",
      `Title: Lesson for every project: ${lesson.split(/[.:]/)[0]?.trim()}`,
      "",
      lesson.trim(),
    ].join("\n"),
  );
}
