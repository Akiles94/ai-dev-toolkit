import { isAbsolute, normalize, sep } from "node:path";
import { fail, ok, type Result } from "../../shared/result/result.ts";
import { SEVERITIES } from "../findings/finding.ts";
import type { FailOn } from "../gate/gate.ts";

// The `security` key of `.aidt/config.json`: its shape, its defaults and its mistakes.

type Preset = "node" | "react" | "next" | "none";

/** What a project can write. Everything is optional; an explicit value wins over the preset. */
export interface SecurityConfig {
  preset?: Preset;
  scanners?: {
    semgrep?: { enabled?: boolean; configs?: string[]; extraArgs?: string[] };
    trivy?: { enabled?: boolean; extraArgs?: string[] };
    gitleaks?: { enabled?: boolean; extraArgs?: string[] };
  };
  include?: string[];
  exclude?: string[];
  failOn?: FailOn;
  baselinePath?: string;
  reportDir?: string;
  timeoutMs?: number;
  concurrency?: number;
  /** The ref `--changed-only` compares against, when `--base` does not say. */
  base?: string;
}

interface ToolSettings {
  enabled: boolean;
  extraArgs: string[];
}

export interface SecuritySettings {
  semgrep: ToolSettings & { configs: string[] };
  trivy: ToolSettings;
  gitleaks: ToolSettings;
  /** `undefined` scans every file. */
  include: string[] | undefined;
  exclude: string[];
  failOn: FailOn;
  baselinePath: string;
  reportDir: string;
  timeoutMs: number;
  concurrency: number;
  base: string | undefined;
}

const NODE = ["p/typescript", "p/nodejs", "p/owasp-top-ten", "p/secrets"];

/** The Semgrep rule sets of each stack. */
const PRESETS: Record<Preset, readonly string[]> = {
  node: NODE,
  react: [...NODE, "p/react"],
  next: [...NODE, "p/react", "p/nextjs"],
  none: [],
};

const DEFAULT_EXCLUDE = ["node_modules", "dist", "build", "coverage", ".next"].map(
  (folder) => `**/${folder}/**`,
);

/** A check returns what was expected, or `undefined` when the value is fine. */
type Check = (value: unknown) => string | undefined;

const must = (test: (value: unknown) => boolean, expected: string): Check => {
  return (value) => (test(value) ? undefined : expected);
};

const oneOf = (values: readonly string[]): Check =>
  must((v) => values.includes(v as string), `one of ${values.join(", ")}`);

const strings = must(
  (v) => Array.isArray(v) && v.every((item) => typeof item === "string"),
  "a list of strings",
);
const flag = must((v) => typeof v === "boolean", "true or false");
const positive = must((v) => Number.isInteger(v) && (v as number) > 0, "a whole number above 0");
const text = must((v) => typeof v === "string" && v !== "", "a text");

/** Both are written to, so neither may point outside the repository. */
const insideRepo = must((v) => {
  if (typeof v !== "string" || v === "" || isAbsolute(v)) return false;
  const path = normalize(v);
  return path !== "." && path !== ".." && !path.startsWith(`..${sep}`);
}, "a path inside the repository");

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The problems of an object whose keys are exactly those of `shape`, at most. */
function problems(value: unknown, shape: Record<string, Check>, at: string): string[] {
  if (value === undefined) return [];
  if (!isObject(value)) return [`${at} must be an object`];
  return Object.entries(value).flatMap(([key, item]) => {
    const check = shape[key];
    if (!check) return [`${at}.${key} is not a setting`];
    const expected = check(item);
    return expected ? [`${at}.${key} must be ${expected}`] : [];
  });
}

const object = must(isObject, "an object");

function validate(raw: Record<string, unknown>): string[] {
  const shape: Record<string, Check> = {
    preset: oneOf(Object.keys(PRESETS)),
    scanners: object,
    include: strings,
    exclude: strings,
    failOn: oneOf([...SEVERITIES, "never"]),
    baselinePath: insideRepo,
    reportDir: insideRepo,
    timeoutMs: positive,
    concurrency: positive,
    base: text,
  };
  const scanners = isObject(raw.scanners) ? raw.scanners : {};
  const tool = { enabled: flag, extraArgs: strings };
  const tools = { semgrep: { ...tool, configs: strings }, trivy: tool, gitleaks: tool };
  const unknown = Object.keys(scanners).filter((id) => !(id in tools));
  return [
    ...problems(raw, shape, "security"),
    ...unknown.map((id) => `security.scanners.${id} is not a scanner`),
    ...Object.entries(tools).flatMap(([id, keys]) =>
      problems(scanners[id], keys, `security.scanners.${id}`),
    ),
  ];
}

const toolSettings = (tool: { enabled?: boolean; extraArgs?: string[] } = {}): ToolSettings => ({
  enabled: tool.enabled ?? true,
  extraArgs: tool.extraArgs ?? [],
});

/** `./out/` → `out`: the report folder is also excluded from the scan by this name. */
const folder = (path: string): string => normalize(path).split(sep).join("/").replace(/\/+$/, "");

/** The settings of a scan, or every mistake in what the project wrote. */
export function resolveSettings(raw: Record<string, unknown>): Result<SecuritySettings, string[]> {
  const mistakes = validate(raw);
  if (mistakes.length > 0) return fail(mistakes);
  const config = raw as SecurityConfig;
  const { semgrep, trivy, gitleaks } = config.scanners ?? {};
  return ok({
    semgrep: {
      ...toolSettings(semgrep),
      configs: semgrep?.configs ?? [...PRESETS[config.preset ?? "node"]],
    },
    trivy: toolSettings(trivy),
    gitleaks: toolSettings(gitleaks),
    include: config.include,
    exclude: config.exclude ?? DEFAULT_EXCLUDE,
    failOn: config.failOn ?? "high",
    baselinePath: config.baselinePath ?? ".aidt/security/baseline.json",
    reportDir: folder(config.reportDir ?? ".review"),
    timeoutMs: config.timeoutMs ?? 300_000,
    concurrency: config.concurrency ?? 3,
    base: config.base,
  });
}
