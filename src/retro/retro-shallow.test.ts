import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readShallow } from "./retro-shallow.ts";
import { DAY, fixture, run, START } from "./testing/history-repo.ts";

/** A project with commits on days 0, 6 and 13, and a depth-1 clone of it. */
function shallowClone() {
  const f = fixture();
  f.commit(0, "start", { "a.ts": "1\n" });
  f.commit(6, "middle", { "a.ts": "2\n" });
  f.commit(13, "latest", { "a.ts": "3\n" });
  const clone = join(mkdtempSync(join(tmpdir(), "aidt-clone-")), "work");
  run(f.repo, ["clone", "-q", "--depth", "1", `file://${f.repo}`, clone]);
  return { origin: f.repo, clone };
}

describe("readShallow", () => {
  it("R5: a shallow clone says how many days are missing", async () => {
    const { origin, clone } = shallowClone();

    expect(await readShallow(clone)).toEqual({
      shallow: true,
      oldestAt: START + 13 * DAY,
      missingDays: 13,
    });
    expect(await readShallow(origin)).toEqual({ shallow: false });
    // Nothing was fetched into the project.
    expect(run(clone, ["rev-list", "--count", "HEAD"]).trim()).toBe("1");
  });

  it("R5: with the remote out of reach it says the span is unknown instead of guessing", async () => {
    const { clone } = shallowClone();
    run(clone, ["remote", "set-url", "origin", join(tmpdir(), "aidt-no-such-remote")]);

    expect(await readShallow(clone)).toEqual({ shallow: true, oldestAt: START + 13 * DAY });
  });
});
