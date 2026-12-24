import { type ChildProcess, spawn } from "node:child_process";

/**
 * Stops a program and everything it started: its process group (spawn it with `detached` outside
 * Windows), or its process tree on Windows.
 */
export function killTree(child: ChildProcess | undefined): void {
  if (!child?.pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else process.kill(-child.pid);
  } catch {
    // Already gone.
  }
}
