import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readHistory } from "./retro-history.ts";

const DAY = 86_400;
const START = Date.UTC(2026, 0, 1) / 1000;

function run(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync("git", args, { cwd, env: { ...process.env, ...env }, encoding: "utf8" });
}

/** A repository whose commits are made on a given day, so ages are exact. */
function fixture() {
  const repo = mkdtempSync(join(tmpdir(), "aidt-retro-"));
  run(repo, ["init", "-q", "-b", "main"]);
  run(repo, ["config", "user.email", "a@example.com"]);
  run(repo, ["config", "user.name", "Someone"]);
  run(repo, ["config", "uploadpack.allowFilter", "true"]);
  return {
    repo,
    /** Writes the files and commits them `day` days after the start; returns the commit. */
    commit(day: number, message: string, files: Record<string, string>): string {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(join(repo, path, ".."), { recursive: true });
        writeFileSync(join(repo, path), content);
      }
      const date = `${START + day * DAY} +0000`;
      run(repo, ["add", "."]);
      run(repo, ["commit", "-q", "-m", message], {
        GIT_AUTHOR_DATE: date,
        GIT_COMMITTER_DATE: date,
      });
      return run(repo, ["rev-parse", "HEAD"]).trim();
    },
  };
}

describe("readHistory", () => {
  it("R2: each removed line is traced to the commit that wrote it", async () => {
    const f = fixture();
    const c1 = f.commit(0, "feat: start", { "a.ts": "one\ntwo\nthree\nfour\n" });
    const c2 = f.commit(2, "feat: change two", { "a.ts": "one\nTWO\nthree\nfour\n" });
    f.commit(3, "style: indent three", { "a.ts": "one\nTWO\n  three\nfour\n" });
    const c4 = f.commit(5, "rework", { "a.ts": "ONE\nTWO!\nfour\n" });

    const result = await readHistory(f.repo);
    if (!result.ok) throw new Error(result.error);
    const rework = result.value.commits.find((c) => c.sha === c4);
    const origins = rework?.hunks
      .flatMap((h) => h.origins)
      .map((o) => [o.sha, o.writtenAt, o.lines]);
    // Lines 1 and 3 are c1's (re-indenting 3 did not take it), line 2 is c2's.
    expect(origins).toContainEqual([c1, START, 2]);
    expect(origins).toContainEqual([c2, START + 2 * DAY, 1]);
    expect(rework?.hunks.reduce((n, h) => n + h.removed, 0)).toBe(3);
    expect(rework?.hunks.every((h) => h.traced)).toBe(true);
  });

  it("R2: a renamed file is traced through its old name; added-only hunks have no origin", async () => {
    const f = fixture();
    const c1 = f.commit(0, "start", { "old.ts": "keep\nchange\n" });
    run(f.repo, ["mv", "old.ts", "new.ts"]);
    const c2 = f.commit(1, "rename and edit", { "new.ts": "keep\nchanged\nadded\n" });

    const result = await readHistory(f.repo);
    if (!result.ok) throw new Error(result.error);
    const rename = result.value.commits.find((c) => c.sha === c2);
    expect(rename?.hunks.flatMap((h) => h.origins.map((o) => o.sha))).toEqual([c1]);
    const first = result.value.commits.find((c) => c.sha === c1);
    expect(first?.hunks).toEqual([
      { path: "old.ts", removed: 0, added: 2, traced: true, origins: [] },
    ]);
  });

  it("leaves out tests, documentation and lockfiles, and says when a test was touched", async () => {
    const f = fixture();
    f.commit(0, "start", {
      "a.ts": "x\n",
      "a.test.ts": "t\n",
      "README.md": "r\n",
      "package-lock.json": "{}\n",
    });
    const c2 = f.commit(1, "next", {
      "a.ts": "y\n",
      "a.test.ts": "u\n",
      "README.md": "s\n",
      "package-lock.json": "{ }\n",
    });

    const result = await readHistory(f.repo);
    if (!result.ok) throw new Error(result.error);
    const next = result.value.commits.find((c) => c.sha === c2);
    expect(next?.hunks.map((h) => h.path)).toEqual(["a.ts"]);
    expect(next?.testsTouched).toBe(true);
    expect(result.value.commits.find((c) => c.sha !== c2)?.testsTouched).toBe(true);
  });

  it("lists a commit with more hunks than the cap as bulk, without analysing it", async () => {
    const f = fixture();
    f.commit(0, "start", { "a.ts": "1\n2\n3\n4\n5\n", "b.ts": "1\n" });
    const c2 = f.commit(1, "bulk", { "a.ts": "1\nX\n3\nY\n5\n", "b.ts": "2\n" });

    const result = await readHistory(f.repo, { maxHunks: 2 });
    if (!result.ok) throw new Error(result.error);
    expect(result.value.commits.find((c) => c.sha === c2)).toMatchObject({ bulk: true, hunks: [] });
  });

  it("reads annotated and lightweight tags with their commit, filtered by pattern", async () => {
    const f = fixture();
    const c1 = f.commit(0, "start", { "a.ts": "x\n" });
    const c2 = f.commit(4, "next", { "a.ts": "y\n" });
    run(f.repo, ["tag", "-a", "v1.0.0", "-m", "one", c1], {
      GIT_COMMITTER_DATE: `${START + DAY} +0000`,
    });
    run(f.repo, ["tag", "wip", c2]);

    const all = await readHistory(f.repo);
    const releases = await readHistory(f.repo, { tagPattern: "v*" });
    if (!all.ok || !releases.ok) throw new Error("history failed");
    expect(all.value.tags.map((t) => [t.name, t.commit])).toEqual([
      ["v1.0.0", c1],
      ["wip", c2],
    ]);
    expect(releases.value.tags).toEqual([{ name: "v1.0.0", commit: c1, at: START + DAY }]);
  });

  it("fails as a value outside a repository", async () => {
    const result = await readHistory(mkdtempSync(join(tmpdir(), "aidt-none-")));
    expect(result.ok).toBe(false);
  });
});
