import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const DAY = 86_400;
export const START = Date.UTC(2026, 0, 1) / 1000;

export function run(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync("git", args, { cwd, env: { ...process.env, ...env }, encoding: "utf8" });
}

/** A repository whose commits are made on a given day, so ages are exact. */
export function fixture() {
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
