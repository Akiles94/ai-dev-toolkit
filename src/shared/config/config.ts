import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Toolkit settings that the mechanical commands need. Loaded from `.aidt/config.json`. */
export interface AidtConfig {
  limits: {
    /** Target maximum of production lines per section (tests and noise excluded). */
    sectionLines: number;
    /** Globs for files that never count as reviewable code (lockfiles, generated, snapshots…). */
    exclude: string[];
  };
  tests: {
    /** Globs that identify test files. Counted apart from production code. */
    patterns: string[];
  };
  configFiles: {
    /** Globs for tooling configuration (package.json, tsconfig, CI…). Counted apart. */
    patterns: string[];
  };
  guide: {
    /** Marker that identifies removable guide comments, e.g. `// @guide: …`. */
    marker: string;
  };
  sync: {
    /** Folder with the canonical agents, relative to the repository root. */
    agents: string;
    /** AI tools to render the agents for. */
    harnesses: string[];
  };
  /**
   * Which model each agent runs on. `agents` changes an agent's tier (`efficient`, `balanced`,
   * `max`); every other key is an AI tool (`claude-code`, `copilot`) mapping each tier to a model.
   * A tier with no model in a tool leaves the choice to that tool (Copilot: the chat's model).
   */
  models: Record<string, Record<string, string>>;
  structure: {
    /** The project's structure decision; its "Exceptions" section lists globs the audit skips. */
    decision: string;
    /** Source file extensions the audit looks at; everything else is ignored. */
    extensions: string[];
    maxFileLines: number;
    maxFolderFiles: number;
    /** Names that hold whatever had no home (`utils`): always reported. */
    junkNames: string[];
    /** Umbrella folders (`shared`): fine only when every file in them sits in a subject subfolder. */
    umbrellaNames: string[];
    /** One-file-for-everything names (`api`, `types`): reported at a source root or umbrella. */
    globalNames: string[];
    /** File names that may sit among folders as entry points (`index`, `main`). */
    entryNames: string[];
  };
  context: {
    /** Rules files the AI tools load by themselves; `CLAUDE.md` `@` imports are followed. */
    always: string[];
    /** Files every session is told to read first (the status). */
    start: string[];
    /** Estimated tokens each layer may take before `aidt context check` fails. */
    budget: { always: number; start: number };
  };
  demo: {
    /**
     * The command that starts the product for a recording, stopped after it. In the config and
     * not in the script, so an agent that writes scripts cannot make a render run something else.
     */
    start?: string;
    /** Folder for the rendered videos, ignored by git: only the scripts are committed. */
    output: string;
    /** `language` and `gender` pick a voice; `model` (and `speaker`) name any Piper voice instead. */
    voice: { language: string; gender: "female" | "male"; model?: string; speaker?: number };
    /** Where the voice models are; `~` is the user's home. */
    voices: string;
    /** The Piper command. */
    piper: string;
    /** `file`: a .vtt next to the video · `burned`: drawn into it · `none`. */
    subtitles: "file" | "burned" | "none";
  };
  qa: {
    /** Folder for what `aidt qa walk` leaves (screenshots, page texts, logs), ignored by git. */
    output: string;
    /**
     * What a walk may reach: `local` (this machine, any port) and origins such as
     * `https://staging.example.com`. In the config because the agent that writes walks cannot
     * write it.
     */
    origins: string[];
  };
  /** `aidt retro` and the retro agent. */
  retro: {
    /** Rewriting lines younger than this many days makes a commit a correction candidate. */
    recentDays: number;
    /** A commit with more hunks is a bulk change: listed, not analysed. */
    maxHunks: number;
    /** Under this many cases a figure says «not enough data» instead of a trend. */
    minCases: number;
    /** Retros a lesson stays quiet, covered by a check, before it is proposed for deletion. */
    quietBlocks: number;
    /** Tokens an agent may load from the lessons layer for one task. */
    lessonsBudget: number;
    /** Tokens of the digest: the heaviest candidates first, the rest only counted. */
    digestBudget: number;
    /** Candidate diffs the retro agent opens at most. */
    maxDiffs: number;
    /** A `git tag --list` pattern for releases; every tag when empty. */
    releaseTags: string;
    /** Claude Code's folder; empty: `CLAUDE_CONFIG_DIR` or `~/.claude`. */
    sessions: string;
    /** Rates that override or extend the shipped rate card: `$/M tokens` [fresh, cache read, cache write, output]. */
    prices: { date?: string; rates?: Record<string, [number, number, number, number]> };
  };
}

export const DEFAULT_CONFIG: AidtConfig = {
  limits: {
    sectionLines: 300,
    exclude: [
      "**/package-lock.json",
      "**/npm-shrinkwrap.json",
      "**/pnpm-lock.yaml",
      "**/yarn.lock",
      "**/bun.lock",
      "**/bun.lockb",
      "**/Cargo.lock",
      "**/poetry.lock",
      "**/composer.lock",
      "**/Gemfile.lock",
      "**/go.sum",
      "**/*.snap",
      "**/__snapshots__/**",
      "**/*.generated.*",
      "**/generated/**",
      "**/dist/**",
      "**/build/**",
      "**/*.min.*",
      "**/*.map",
      ".aidt/tasks/**",
    ],
  },
  tests: {
    patterns: [
      "**/*.test.*",
      "**/*.spec.*",
      "**/__tests__/**",
      "test/**",
      "tests/**",
      "**/*_test.go",
      "**/test_*.py",
    ],
  },
  configFiles: {
    patterns: [
      "**/package.json",
      "**/tsconfig*.json",
      "**/jsconfig*.json",
      "**/*.config.{js,cjs,mjs,ts,cts,mts,json}",
      "**/biome.json",
      "**/biome.jsonc",
      "**/knip.json",
      "**/knip.jsonc",
      "**/.jscpd.json",
      "**/.dependency-cruiser.*",
      "**/.eslintrc*",
      "**/.prettierrc*",
      "**/.editorconfig",
      "**/.gitignore",
      "**/.gitattributes",
      "**/.nvmrc",
      "**/.node-version",
      "**/.npmrc",
      ".github/**",
      ".vscode/**",
      ".aidt/config.json",
    ],
  },
  guide: { marker: "@guide" },
  sync: { agents: ".aidt/agents", harnesses: ["copilot", "claude-code"] },
  models: {
    agents: {},
    "claude-code": { efficient: "haiku", balanced: "sonnet", max: "opus" },
    copilot: {},
  },
  structure: {
    decision: ".aidt/structure.md",
    extensions: [
      ...["ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte"],
      ...["go", "cs", "java", "kt", "kts", "swift", "py", "rb", "php", "rs", "dart"],
    ],
    maxFileLines: 300,
    maxFolderFiles: 15,
    junkNames: ["utils", "util", "helpers", "helper", "misc", "general", "stuff", "functions"],
    umbrellaNames: ["shared", "common", "lib", "core"],
    globalNames: ["api", "types", "constants", "store", "services", "endpoints", "interfaces"],
    entryNames: ["index", "main", "app", "server", "program", "cli", "mod", "lib", "startup"],
  },
  context: {
    always: ["AGENTS.md", "CLAUDE.md", ".github/copilot-instructions.md"],
    start: [".aidt/status.md"],
    budget: { always: 3000, start: 2500 },
  },
  demo: {
    output: ".aidt/demo",
    voice: { language: "en-US", gender: "female" },
    voices: "~/.cache/aidt/voices",
    piper: "piper",
    subtitles: "file",
  },
  qa: { output: ".aidt/qa", origins: ["local"] },
  retro: {
    recentDays: 14,
    maxHunks: 200,
    minCases: 5,
    quietBlocks: 3,
    lessonsBudget: 1500,
    digestBudget: 8000,
    maxDiffs: 15,
    releaseTags: "",
    sessions: "",
    prices: {},
  },
};

const CONFIG_PATH = join(".aidt", "config.json");

/** Each tool's map is merged over its defaults, so setting one tier keeps the others. */
function mergeModels(
  overrides: Partial<Record<string, Record<string, string>>> = {},
): AidtConfig["models"] {
  const keys = new Set([...Object.keys(DEFAULT_CONFIG.models), ...Object.keys(overrides)]);
  return Object.fromEntries(
    [...keys].map((key) => [key, { ...DEFAULT_CONFIG.models[key], ...overrides[key] }]),
  );
}

/**
 * Reads `.aidt/config.json` and merges it over the defaults, one group at a time.
 * A missing file means "use the defaults"; an invalid one is an error the user must fix.
 */
export async function loadConfig(repoRoot: string): Promise<AidtConfig> {
  let raw: string;
  try {
    raw = await readFile(join(repoRoot, CONFIG_PATH), "utf8");
  } catch {
    return DEFAULT_CONFIG;
  }
  const parsed = JSON.parse(raw) as Partial<{ [K in keyof AidtConfig]: Partial<AidtConfig[K]> }>;
  return {
    limits: { ...DEFAULT_CONFIG.limits, ...parsed.limits },
    tests: { ...DEFAULT_CONFIG.tests, ...parsed.tests },
    configFiles: { ...DEFAULT_CONFIG.configFiles, ...parsed.configFiles },
    guide: { ...DEFAULT_CONFIG.guide, ...parsed.guide },
    sync: { ...DEFAULT_CONFIG.sync, ...parsed.sync },
    models: mergeModels(parsed.models),
    structure: { ...DEFAULT_CONFIG.structure, ...parsed.structure },
    context: {
      ...DEFAULT_CONFIG.context,
      ...parsed.context,
      budget: { ...DEFAULT_CONFIG.context.budget, ...parsed.context?.budget },
    },
    demo: {
      ...DEFAULT_CONFIG.demo,
      ...parsed.demo,
      voice: { ...DEFAULT_CONFIG.demo.voice, ...parsed.demo?.voice },
    },
    qa: { ...DEFAULT_CONFIG.qa, ...parsed.qa },
    retro: { ...DEFAULT_CONFIG.retro, ...parsed.retro },
  };
}
