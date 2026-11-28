import type { FixJob } from "./state";

const POLL_MS = 5 * 60 * 1000;

export async function settleEach(tasks: (() => Promise<unknown>)[]): Promise<number> {
  let finished = 0;
  for (const task of tasks) {
    try {
      await task();
      finished += 1;
    } catch {
      continue;
    }
  }
  return finished;
}

export function pollDue(syncedAt: string | null, now: Date): boolean {
  if (syncedAt === null) {
    return true;
  }
  return now.getTime() - Date.parse(syncedAt) >= POLL_MS;
}

export function applyPullState(job: FixJob, pull: { state: "open" | "closed" | "merged"; mergeSha: string | null }, now: string): { job: FixJob; event: "fix_merged" | "fix_closed" | null } {
  const next = { ...job, syncedAt: now, updatedAt: now };
  if (pull.state === "merged") {
    return { job: { ...next, state: "merged", mergeSha: pull.mergeSha, confirmation: job.confirmation ?? "unconfirmed" }, event: job.state === "merged" ? null : "fix_merged" };
  }
  if (pull.state === "closed") {
    return { job: { ...next, state: "closed", branch: null }, event: job.state === "closed" ? null : "fix_closed" };
  }
  return { job: next, event: null };
}

export function confirmAgainst(job: FixJob, findings: { ruleId: string; foldKey: string }[]): FixJob {
  if (job.state !== "merged") {
    return job;
  }
  const still = findings.some((finding) => finding.ruleId === job.ruleId && job.folds.includes(finding.foldKey));
  return { ...job, confirmation: still ? "unconfirmed" : "fixed" };
}
