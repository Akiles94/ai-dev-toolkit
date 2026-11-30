import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { folderName, readSessions } from "./retro-sessions.ts";
import { fixture } from "./testing/history-repo.ts";
import { costLine, reply, SENTINEL, userLine, writeRecord } from "./testing/session-records.ts";

const A = "model-a";
const B = "model-b";

describe("readSessions", () => {
  it("R25: conversation text in a record never reaches the output", async () => {
    const { repo } = fixture();
    const dir = writeRecord(repo, "s1", [
      userLine("2026-11-20T14:00:00Z"),
      reply("m1", "2026-11-20T14:00:05Z", A, [10, 100, 20, 5]),
      // The same reply split into two lines repeats its usage: counted once.
      reply("m1", "2026-11-20T14:00:06Z", A, [10, 100, 20, 5]),
      reply("m2", "2026-11-20T14:01:00Z", B, [3, 0, 0, 7]),
      "{ not json",
      costLine(1.91, { [A]: 1.5, [B]: 0.41 }),
    ]);
    // A neighbour whose name starts like this repository's is another project: never opened.
    writeRecord(
      `${repo}-other`,
      "s9",
      [reply("x", "2026-11-20T14:00:00Z", A, [999, 0, 0, 0])],
      dir,
    );

    const records = await readSessions(repo, { dir });
    expect(JSON.stringify(records)).not.toContain(SENTINEL);
    if (!records.found) throw new Error(records.missing);
    expect(records.folders).toEqual([join(dir, "projects", folderName(repo))]);
    expect(records.unreadable).toBe(1);
    const [session] = records.sessions;
    expect(records.sessions).toHaveLength(1);
    expect(session?.format).toBe("2.1.3");
    expect(session?.cost).toEqual({ totalUSD: 1.91, byModel: { [A]: 1.5, [B]: 0.41 } });
    expect(session?.messages.map((m) => [m.model, m.branch, m.tokens])).toEqual([
      [A, "feat/x", { fresh: 10, cacheRead: 100, cacheWrite: 20, output: 5 }],
      [B, "feat/x", { fresh: 3, cacheRead: 0, cacheWrite: 0, output: 7 }],
    ]);
    expect(session?.messages[0]?.at).toBe(Date.parse("2026-11-20T14:00:06Z") / 1000);
  });

  it("R11: no records says what is missing and shows no estimate as a measure", async () => {
    const { repo } = fixture();
    const dir = mkdtempSync(join(tmpdir(), "aidt-claude-"));
    const records = await readSessions(repo, { dir });
    expect(records).toEqual({
      found: false,
      missing: expect.stringContaining("cost and model unknown"),
    });
  });

  it("names a project's folder as Claude Code does, on POSIX and Windows paths", () => {
    expect(folderName("/home/me/my_app.v2")).toBe("-home-me-my-app-v2");
    expect(folderName("C:\\Users\\me\\app")).toBe("C--Users-me-app");
  });
});
