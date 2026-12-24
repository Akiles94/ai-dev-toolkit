import type { SecuritySettings } from "../config/security-settings.ts";
import { gitleaksScanner } from "./gitleaks.ts";
import type { Scanner } from "./scanner.port.ts";
import { semgrepScanner } from "./semgrep.ts";
import { trivyScanner } from "./trivy.ts";

/** A scanner as this project uses it. */
export interface RegisteredScanner {
  readonly scanner: Scanner;
  /** Why it does not run here, when the config says so. */
  readonly off?: string;
  /** Scans the whole project even in a changed-only scan. */
  readonly wholeProject?: boolean;
  readonly extraArgs: readonly string[];
}

const DISABLED = "disabled in the config";

/** Every scanner of this version, in the order they are reported. */
export function registeredScanners(settings: SecuritySettings): RegisteredScanner[] {
  const { semgrep, trivy, gitleaks, exclude } = settings;
  const noRules = "no rules: set security.preset or security.scanners.semgrep.configs";
  const semgrepOff = semgrep.enabled ? semgrep.configs.length === 0 && noRules : DISABLED;
  return [
    {
      scanner: semgrepScanner(semgrep.configs, exclude),
      extraArgs: semgrep.extraArgs,
      ...(semgrepOff && { off: semgrepOff }),
    },
    {
      scanner: trivyScanner(),
      extraArgs: trivy.extraArgs,
      wholeProject: true,
      ...(!trivy.enabled && { off: DISABLED }),
    },
    {
      scanner: gitleaksScanner(),
      extraArgs: gitleaks.extraArgs,
      ...(!gitleaks.enabled && { off: DISABLED }),
    },
  ];
}
