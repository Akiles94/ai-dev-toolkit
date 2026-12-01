import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAgent } from "../../src/sync/agent.ts";

const read = (path: string) => readFileSync(join(import.meta.dirname, path), "utf8");
const ROOT = join(import.meta.dirname, "..", "..");
const doc = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("retro agent", () => {
  const parsed = parseAgent("retro.md", read("agents/retro.md"));
  const agent = parsed.ok ? parsed.value : undefined;
  const practice = read("practices/retro-routing.md");

  it("R29: the agent, templates and practice parse like the other products'", () => {
    expect(parsed.ok).toBe(true);
    expect(agent?.tier).toBe("balanced");
    expect(agent?.context).toBe("fresh");
    expect(agent?.capabilities.includes("edit")).toBe(false);
    expect(readdirSync(join(import.meta.dirname, "templates")).sort()).toEqual([
      "lesson.md",
      "retro-report.md",
    ]);
    for (const template of ["lesson.md", "retro-report.md"]) {
      expect(read(`templates/${template}`)).toMatch(/^<!--\n {2}Template: /);
    }
    expect(agent?.instructions).toContain(".aidt/practices/retro-routing.md");
  });

  it("R18: an agent file changes only by an approved diff, never the retro's own", () => {
    expect(agent?.writes).toEqual([
      ".aidt/lessons/*.md",
      ".aidt/agents/*.md",
      ".aidt/retro/*.md",
      ".aidt/config.json",
    ]);
    expect(practice).toContain("## Agent files: by diff, on approval");
    expect(practice).toContain("never `retro.md` itself; never remove the lessons line");
    expect(agent?.instructions).toContain("**Yes to an agent-file change:**");
    expect(agent?.instructions).toContain("Never the diff of `retro.md` itself");
  });

  it("R31: under minCases a proposal needs a recorded finding and is marked single evidence", () => {
    expect(agent?.instructions).toContain("«single evidence»");
    expect(practice).toContain("Commits alone under `retro.minCases` never justify a proposal.");
    expect(read("templates/retro-report.md")).toContain("**Single evidence:**");
  });

  it("R16: the practice routes each finding to the earliest stage", () => {
    expect(practice).toContain("**earliest stage**");
    for (const stage of ["`refine`", "`plan`", "`build`", "`review`", "`qa`", "Setting"]) {
      expect(practice).toContain(stage);
    }
    expect(agent?.instructions).toContain("which stage could\nhave avoided it or caught it first");
  });

  it("R17: the practice asks for a mechanical check first", () => {
    expect(practice).toMatch(/## Mechanical first[\s\S]*\*\*test\*\*, a \*\*lint\s+rule\*\*/);
    expect(practice).toContain("Propose only text when no check can say it, and say why");
    expect(agent?.instructions).toContain("Mechanical first");
  });

  it("R21, R22, R23: model advice both ways, rejected proposals, drafts never sent", () => {
    expect(practice).toContain("Both ways");
    expect(agent?.instructions).toContain('aidt retro reject <id> "<reason>"');
    expect(agent?.instructions).toContain("Nothing is sent");
    expect(agent?.instructions).toMatch(/## 5\. Approval\n\nPresent the proposals one by one/);
  });

  it("R24: the practice offers the retro at block close and never mid-task", () => {
    expect(practice).toContain("Offer the retro when a block closes");
    expect(practice).toContain("Never run it, and never change anything, in the middle of a task");
    expect(agent?.instructions).toContain("Never in the middle of a\ntask");
  });

  it("R30: the agent opens at most maxDiffs candidate diffs", () => {
    expect(agent?.instructions).toContain(
      "Open at most `retro.maxDiffs` candidate diffs (15 by default)",
    );
  });
});

describe("retro real runs", () => {
  it("R28: the page shows both runs with cost and how it was measured", () => {
    const page = doc("docs/retro.md");
    const runs = page.slice(page.indexOf("## Two real runs"), page.indexOf("## Limits"));
    expect(runs).toContain("**ai-dev-toolkit**, git only");
    expect(runs).toContain("**The examples repository**, full workflow records");
    expect(runs.match(/\| \$\d+\.\d{2} · \d+ min \d+ s \|/g)).toHaveLength(2);
    expect(runs).toContain("**How these were measured:**");
    expect(runs).toContain("ai-dev-toolkit-examples/tree/main/examples/retro");
    expect(doc("README.md")).toContain("[Retro](docs/retro.md#two-real-runs)");
  });
});

describe("retro documentation", () => {
  it("R27: the page, the README row, the design section, cli.md and the CHANGELOG exist", () => {
    const page = doc("docs/retro.md");
    for (const heading of [
      "## What it does, step by step",
      "## The lessons layer",
      "## Cost and model",
      "## Limits",
    ]) {
      expect(page).toContain(heading);
    }
    for (const link of page.matchAll(/\]\((\.\.?\/[^)#]+)/g)) {
      expect(existsSync(join(ROOT, "docs", link[1] ?? ""))).toBe(true);
    }
    const readme = doc("README.md");
    expect(readme).toContain("add retro");
    expect(readme).toContain("| `retro` |");
    expect(readme).toContain("[retro](docs/retro.md)");
    expect(doc("docs/design.md")).toContain("### 5.4e Retro");
    expect(doc("docs/cli.md")).toContain("`aidt retro [--json]");
    expect(doc("docs/cli.md")).toContain("`retro.minCases`");
    expect(doc("CHANGELOG.md")).toMatch(/## \[Unreleased\][\s\S]*\*\*`retro` agent\*\*/);
  });
});
