import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { UsageError } from "../../shared/cli/cli-context.ts";
import { git, refExists } from "../../shared/git/git.ts";

/** The ref a changed-only scan compares against: the one named, else `origin/main`, else `main`. */
export async function changedBase(root: string, named: string | undefined): Promise<string> {
  if (named?.startsWith("-")) throw new UsageError(`"${named}" is not a ref.`);
  if (named) return named;
  for (const ref of ["origin/main", "main"]) {
    if (await refExists(root, ref)) return ref;
  }
  throw new UsageError("Neither origin/main nor main exists. Pass --base <ref>.");
}

/** Added, copied, modified and renamed files since `base`, the ones still here as files. */
export async function changedFiles(root: string, base: string): Promise<string[]> {
  const args = ["diff", "--name-only", "--diff-filter=ACMR", "-z", `${base}...HEAD`];
  const paths = (await git(root, args)).split("\0").filter(Boolean);
  const present = await Promise.all(
    paths.map(async (path) => {
      const info = await lstat(join(root, path)).catch(() => undefined);
      return info?.isFile() ? [path] : [];
    }),
  );
  return present.flat();
}
