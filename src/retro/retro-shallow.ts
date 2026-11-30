import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GitError, git } from "../shared/git/git.ts";

export interface Shallow {
  shallow: boolean;
  /** Epoch seconds of the oldest commit the clone has. */
  oldestAt?: number;
  /** Days between the project's first commit and `oldestAt`; absent when unknown. */
  missingDays?: number;
}

/** Epoch seconds of the oldest root commit reachable in `repo`. */
async function earliestCommit(repo: string): Promise<number | undefined> {
  const out = await git(repo, ["log", "--all", "--max-parents=0", "--format=%ct"]);
  const times = out.split("\n").filter(Boolean).map(Number);
  return times.length > 0 ? Math.min(...times) : undefined;
}

/**
 * Whether the clone is partial and how many days of history are missing.
 * The project's first commit is asked of `origin` with a commits-only fetch into a
 * temporary bare repository, deleted afterwards: nothing enters the project and no file
 * content is downloaded. If origin cannot be reached the span stays unknown.
 */
export async function readShallow(repo: string): Promise<Shallow> {
  if ((await git(repo, ["rev-parse", "--is-shallow-repository"])).trim() !== "true") {
    return { shallow: false };
  }
  const oldestAt = await earliestCommit(repo);
  const shallow: Shallow = { shallow: true, ...(oldestAt === undefined ? {} : { oldestAt }) };
  const probe = await mkdtemp(join(tmpdir(), "aidt-probe-"));
  try {
    const url = (await git(repo, ["config", "--get", "remote.origin.url"])).trim();
    await git(probe, ["init", "-q", "--bare"]);
    await git(probe, [
      "fetch",
      "-q",
      "--no-tags",
      "--filter=tree:0",
      url,
      "+refs/heads/*:refs/heads/*",
    ]);
    const first = await earliestCommit(probe);
    if (first !== undefined && oldestAt !== undefined) {
      shallow.missingDays = Math.max(0, Math.floor((oldestAt - first) / 86400));
    }
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
  } finally {
    await rm(probe, { recursive: true, force: true });
  }
  return shallow;
}
