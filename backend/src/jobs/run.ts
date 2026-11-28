import type { JobRecord } from "./model";

export type RunOutcome = { ok: true; progress: JobRecord["progress"] } | { ok: false; error: string };

export function runJob(job: JobRecord): RunOutcome {
  if (job.type === "noop") {
    const failTimes = typeof job.payload.failTimes === "number" ? job.payload.failTimes : 0;
    if (job.attempts <= failTimes) {
      return { ok: false, error: "The test job failed once so the retry could run." };
    }
    return { ok: true, progress: { percent: 100, message: "Test job finished." } };
  }
  return { ok: false, error: "NOT_IN_THIS_PHASE" };
}

export function phaseFailureAttempts(type: JobRecord["type"]): number {
  return type === "noop" ? 3 : 1;
}
