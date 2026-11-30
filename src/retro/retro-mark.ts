import { fail, ok, type Result } from "../shared/result/result.ts";
import {
  readTaskState,
  type StepState,
  type TaskState,
  writeTaskState,
} from "../shared/task/task-state.ts";

export interface Mark {
  action: "start" | "end";
  agent: string;
  /** ISO 8601; the time of the mark. */
  at: string;
  sessionId?: string;
}

const AGENT = /^[a-z][a-z0-9-]*$/;

/**
 * Records in the task's `state.json` which agent ran a step and when (R12). Starting a step
 * closes any step left open, so windows never overlap. Every other field of the state is kept.
 */
export async function markStep(
  root: string,
  branch: string,
  mark: Mark,
): Promise<Result<StepState, string>> {
  if (!AGENT.test(mark.agent)) return fail(`"${mark.agent}" is not an agent name.`);
  const state = await readTaskState(root, branch);
  if (!state) return fail(`No task state for ${branch}: step not marked.`);
  const steps = state.steps ?? [];
  const result = mark.action === "start" ? start(steps, mark) : end(steps, mark);
  if (!result.ok) return result;
  await writeTaskState(root, { ...state, steps } satisfies TaskState);
  return result;
}

function start(steps: StepState[], mark: Mark): Result<StepState, string> {
  for (const open of steps.filter((s) => s.endedAt === undefined)) open.endedAt = mark.at;
  const step: StepState = {
    agent: mark.agent,
    startedAt: mark.at,
    ...(mark.sessionId ? { sessionId: mark.sessionId } : {}),
  };
  steps.push(step);
  return ok(step);
}

function end(steps: StepState[], mark: Mark): Result<StepState, string> {
  const open = steps.findLast((s) => s.agent === mark.agent && s.endedAt === undefined);
  if (!open) return fail(`No open step of ${mark.agent} to end.`);
  open.endedAt = mark.at;
  return ok(open);
}
