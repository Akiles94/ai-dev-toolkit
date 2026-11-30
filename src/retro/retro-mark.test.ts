import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { markStep } from "./retro-mark.ts";
import { fixture } from "./testing/history-repo.ts";

function task() {
  const { repo } = fixture();
  const dir = join(repo, ".aidt/tasks/feat-x");
  mkdirSync(dir, { recursive: true });
  const state = {
    version: 1,
    branch: "feat/x",
    mode: "full",
    phase: "build",
    sections: [],
    own: 1,
  };
  writeFileSync(join(dir, "state.json"), JSON.stringify(state));
  return { repo, read: () => JSON.parse(readFileSync(join(dir, "state.json"), "utf8")) };
}

describe("markStep", () => {
  it("R12: start and end are written to the task's state", async () => {
    const { repo, read } = task();
    const at = (min: number) => `2026-11-20T14:${String(min).padStart(2, "0")}:00Z`;
    await markStep(repo, "feat/x", { action: "start", agent: "refiner", at: at(0) });
    // Starting the builder closes the refiner's step left open.
    await markStep(repo, "feat/x", {
      action: "start",
      agent: "builder",
      at: at(5),
      sessionId: "s1",
    });
    const ended = await markStep(repo, "feat/x", { action: "end", agent: "builder", at: at(40) });
    expect(ended.ok).toBe(true);
    const state = read();
    expect(state.steps).toEqual([
      { agent: "refiner", startedAt: at(0), endedAt: at(5) },
      { agent: "builder", startedAt: at(5), endedAt: at(40), sessionId: "s1" },
    ]);
    expect(state.own).toBe(1);
    expect(state.mode).toBe("full");
  });

  it("refuses an end with no open step, a bad name and a branch without a task", async () => {
    const { repo } = task();
    const at = "2026-11-20T14:00:00Z";
    const end = await markStep(repo, "feat/x", { action: "end", agent: "qa", at });
    expect(end).toEqual({ ok: false, error: "No open step of qa to end." });
    const bad = await markStep(repo, "feat/x", { action: "start", agent: "Bad name", at });
    expect(bad.ok).toBe(false);
    const none = await markStep(repo, "feat/y", { action: "start", agent: "qa", at });
    expect(none).toEqual({ ok: false, error: "No task state for feat/y: step not marked." });
  });
});
