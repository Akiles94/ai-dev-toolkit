import { matchesGlob } from "node:path";

/**
 * `matchesGlob` never matches a dot file or folder with `*` or `**`, so the glob for `node_modules`
 * would miss `node_modules/.pnpm` and a scan would skip `.env`. Hiding the leading dots from it,
 * on both sides, makes them ordinary names.
 */
const unhide = (text: string): string => text.replace(/(^|\/)\./g, "$1\u0001");

export const matchesAny = (path: string, globs: readonly string[]): boolean =>
  globs.some((glob) => matchesGlob(unhide(path), unhide(glob)));

/** Whether a file is scanned: inside `include` (everything when there is none), not excluded. */
export const isSelected = (
  path: string,
  include: readonly string[] | undefined,
  exclude: readonly string[],
): boolean => (!include || matchesAny(path, include)) && !matchesAny(path, exclude);
