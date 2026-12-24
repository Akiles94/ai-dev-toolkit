import { describe, expect, it } from "vitest";
import { finding } from "../scanners/testing/fake-scanner.ts";
import { compareFindings, getFindingsForPaths, type ScanResult } from "./finding.ts";

const result = {
  findings: [
    finding({ path: "src/a.ts" }),
    finding({ path: "src/a.ts.bak" }),
    finding({ path: "src/shop/b.ts" }),
  ],
} as ScanResult;

const paths = (wanted: string[]) => getFindingsForPaths(result, wanted).map((f) => f.location.path);

describe("getFindingsForPaths", () => {
  it("matches a file exactly, after normalising the path", () => {
    expect(paths(["./src/a.ts"])).toEqual(["src/a.ts"]);
    expect(paths(["src\\shop\\b.ts"])).toEqual(["src/shop/b.ts"]);
  });

  it("matches a folder only when the path ends in /", () => {
    expect(paths(["src/shop/"])).toEqual(["src/shop/b.ts"]);
    expect(paths(["src/shop"])).toEqual([]);
  });
});

describe("compareFindings", () => {
  it("puts the worst first", () => {
    const list = [finding({ severity: "low" }), finding({ severity: "critical" })];
    expect(list.sort(compareFindings).map((f) => f.severity)).toEqual(["critical", "low"]);
  });
});
