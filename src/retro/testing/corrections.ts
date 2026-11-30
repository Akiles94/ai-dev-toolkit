import type { Corrections } from "../retro-corrections.ts";

type Correction = Corrections["candidates"][number];

/** A correction as S2 finds it, with what a test needs to set. */
export function correction(sha: string, set: Partial<Correction> = {}, rewrites: string[] = []) {
  return {
    sha,
    subject: `change ${sha}`,
    committedAt: 0,
    hint: false,
    ageDays: 1,
    testTouched: false,
    files: ["src/a.ts"],
    released: false,
    chain: 1,
    rewrites: rewrites.map((r) => ({ sha: r, lines: 3, writtenAt: 0, ageDays: 1 })),
    ...set,
  };
}

export const corrections = (...candidates: Correction[]): Corrections => ({
  candidates,
  chains: [],
  notTraceable: [],
  bulk: [],
  releases: false,
});
