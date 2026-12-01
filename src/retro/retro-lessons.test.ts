import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Flags } from "../shared/cli/cli-context.ts";
import { DEFAULT_CONFIG } from "../shared/config/config.ts";
import { retroCommand } from "./retro.command.ts";
import { checkAgents, checkLayer, draftIssue, judge, readLayer, select } from "./retro-lessons.ts";
import { fixture } from "./testing/history-repo.ts";

const entry = (id: string, paths: string, set: Record<string, string> = {}) => {
  const fields = {
    Stages: "build, review",
    "Applies to": paths,
    Evidence: "abc1234",
    Date: "2026-11-20",
    "Worked if": "no correction of this kind for 3 blocks",
    ...set,
  };
  const lines = Object.entries(fields)
    .filter(([, v]) => v !== "")
    .map(([k, v]) => `- ${k}: ${v}`);
  return `## ${id} · A lesson\n${lines.join("\n")}\n\nCheck the guard before reading.\n`;
};

function layer(files: Record<string, string>) {
  const { repo } = fixture();
  mkdirSync(join(repo, ".aidt/lessons"), { recursive: true });
  for (const [file, text] of Object.entries(files))
    writeFileSync(join(repo, ".aidt/lessons", file), text);
  return repo;
}

let out = "";
beforeEach(() => {
  out = "";
  vi.spyOn(process.stdout, "write").mockImplementation((text) => {
    out += String(text);
    return true;
  });
});
afterEach(() => vi.restoreAllMocks());

const retro = (root: string, rest: string[], flags: Flags = {}) =>
  retroCommand({ root, config: DEFAULT_CONFIG, flags }, rest);

describe("the lessons layer", () => {
  it("R18: a task gets only the lessons of the code it touches", async () => {
    const files: Record<string, string> = { "general.md": entry("L-gen-1", "") };
    for (let a = 1; a <= 54; a++) {
      const area = `a${String(a).padStart(2, "0")}`;
      files[`${area}.md`] = [1, 2, 3]
        .map((n) => entry(`L-${area}-${n}`, `src/${area}/`))
        .join("\n");
    }
    const repo = layer(files);
    const read = await readLayer(repo);
    expect(read.lessons).toHaveLength(163);
    const { loaded } = select(read, "build", ["src/a07/send.ts"], 1500);
    expect(loaded.map((l) => l.id)).toEqual(["L-a07-1", "L-a07-2", "L-a07-3", "L-gen-1"]);
    expect(select(read, "refine", ["src/a07/send.ts"], 1500).loaded).toEqual([]);

    expect(await retro(repo, ["lessons", "build", "src/a07"])).toBe(0);
    expect(out).toContain("## L-a07-1 · A lesson");
    expect(out).not.toContain("L-a08-1");
  });

  it("R19: an entry without its fields is refused and a load over budget fails", async () => {
    const long = entry("L-big-1", "src/big/", { "Worked if": "x".repeat(7000) });
    const repo = layer({
      "orders.md": entry("L-o-1", "src/orders/", { Evidence: "" }),
      "big.md": long,
    });
    const read = await readLayer(repo);
    expect(checkLayer(read, 1500)).toEqual([
      ".aidt/lessons/orders.md: L-o-1: missing evidence",
      expect.stringMatching(
        /^\.aidt\/lessons\/big\.md at build: \d+ tokens over the budget of 1500$/,
      ),
      expect.stringMatching(/big\.md at review/),
    ]);
    expect(await retro(repo, ["lessons"], { check: true })).toBe(1);
    expect(select(read, "build", ["src/big/x.ts"], 1500)).toMatchObject({ loaded: [], over: 1 });
  });

  it("R32: --check fails an installed agent that no longer reads its lessons", async () => {
    const repo = layer({});
    mkdirSync(join(repo, ".aidt/agents"), { recursive: true });
    writeFileSync(join(repo, ".aidt/agents/planner.md"), "run aidt retro lessons plan <files>");
    writeFileSync(join(repo, ".aidt/agents/builder.md"), "an edited builder, no lessons line");
    expect(await checkAgents(repo)).toEqual([
      '.aidt/agents/builder.md: no longer runs "aidt retro lessons build"',
    ]);
    expect(await retro(repo, ["lessons"], { check: true })).toBe(1);
    expect(out).toContain("builder.md");
  });

  it('R20: a repeated mistake is "did not work"; a quiet one with a check can be deleted', async () => {
    const repo = layer({
      "orders.md": entry("L-o-1", "src/orders/"),
      "users.md": entry("L-u-1", "src/users/", { Check: "test `src/users/name.test.ts`" }),
      "pay.md": entry("L-p-1", "src/pay/"),
    });
    const back = {
      sha: "9e8d7c6b",
      committedAt: Date.UTC(2026, 10, 25) / 1000,
      files: ["src/orders/guard.ts"],
    };
    const retros = ["2026-11-21", "2026-11-24", "2026-11-28"].map((d) => ({
      at: `${d}T10:00:00Z`,
    }));
    expect(judge(await readLayer(repo), [back], retros, 3)).toEqual([
      {
        id: "L-o-1",
        verdict: "did not work",
        why: "added on 2026-11-20, the mistake came back on 2026-11-25 (9e8d7c6): make it a mechanical check or move it to an earlier stage",
      },
      {
        id: "L-u-1",
        verdict: "can be deleted",
        why: "quiet for 3 retros and covered by test `src/users/name.test.ts`: delete the text",
      },
    ]);
  });

  it("R23: a general lesson's draft with a path, a name or code is refused", async () => {
    const lesson = "Close what you start in the background, and test closing and failing.";
    const draft = draftIssue(lesson, ["orders-app", "Someone Else"]);
    expect(draft.ok && draft.value).toContain(lesson);
    expect(draft.ok && draft.value).toContain("not sent");
    expect(draftIssue("Close the proxy in src/qa/proxy.ts.", [])).toEqual({
      ok: false,
      error: ["it holds a path"],
    });
    expect(draftIssue("Call `server.close()` at the end.", [])).toEqual({
      ok: false,
      error: ["it holds code"],
    });
    expect(
      draftIssue("As Someone Else found in orders-app, close it.", ["orders-app", "Someone Else"]),
    ).toEqual({
      ok: false,
      error: ["it names the project or a person"],
    });
    const f = fixture();
    f.commit(0, "feat: a", { "a.ts": "a\n" });
    expect(await retro(f.repo, ["draft", "Someone found this the hard way"])).toBe(1);
    expect(out).toContain("Not a general lesson yet: it names the project or a person");
  });
});
