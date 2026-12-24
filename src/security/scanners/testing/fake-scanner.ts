import type { Finding } from "../../findings/finding.ts";
import type { RegisteredScanner } from "../registry.ts";
import type { Availability, RawResult, Scanner, ScanOptions } from "../scanner.port.ts";

interface Behaviour {
  findings?: Finding[];
  secrets?: string[];
  note?: string;
  availability?: Availability;
  result?: Partial<RawResult>;
  wholeProject?: boolean;
  off?: string;
  /** Receives what the scan asked it to read. */
  seen?: (options: ScanOptions) => void;
}

/** A scanner that reports what the test says, with no program behind it. */
export function fakeScanner(id: string, behaviour: Behaviour = {}): RegisteredScanner {
  const { findings = [], secrets, availability, result, seen, off, wholeProject, note } = behaviour;
  const scanner: Scanner = {
    id,
    displayName: id,
    detect: async () => availability ?? { available: true, version: "1.0.0" },
    run: async (_ctx, options) => {
      seen?.(options);
      return { scannerId: id, exitCode: 0, stdout: "", stderr: "", durationMs: 1, ...result };
    },
    normalize: () => findings,
    ...(secrets && { secrets: () => secrets }),
    ...(note && { note: () => note }),
  };
  return { scanner, extraArgs: [], ...(off && { off }), ...(wholeProject && { wholeProject }) };
}

/** A finding in `path`, identified by its rule and place. */
export function finding(over: Partial<Finding> & { path?: string } = {}): Finding {
  const { path = "app.ts", ...rest } = over;
  const ruleId = rest.ruleId ?? "rule";
  return {
    fingerprint: `${ruleId}:${path}`,
    scanner: "semgrep",
    ruleId,
    title: ruleId,
    severity: "high",
    confidence: "medium",
    location: { path, startLine: 1 },
    ...rest,
  };
}
