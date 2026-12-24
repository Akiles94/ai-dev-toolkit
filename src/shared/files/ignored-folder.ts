import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * An output folder for files made again from what is committed (videos, screenshots, reports).
 * When this creates it, it gets a `.gitignore` so they stay out of git; a folder that already
 * existed is left as it is (it may hold files that are committed).
 */
export async function prepareIgnoredFolder(
  root: string,
  folder: string,
  why: string,
): Promise<void> {
  const full = join(root, folder);
  const created = await mkdir(full, { recursive: true });
  if (created !== undefined) await writeFile(join(full, ".gitignore"), `# ${why}\n*\n`);
}
