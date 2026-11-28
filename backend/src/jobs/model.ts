import { feedbackEntry } from "../feedback/catalog";

export const JOB_TYPES = ["crawl", "pdf", "fix", "blog", "new_page", "weekly", "noop"] as const;

export type JobType = (typeof JOB_TYPES)[number];
export type JobStatus = "queued" | "running" | "succeeded" | "failed";

export type JobProgress = { percent: number; message: string };

export type JobRecord = {
  jobId: string;
  type: JobType;
  status: JobStatus;
  targetId: string;
  attempts: number;
  maxAttempts: number;
  runAt: Date;
  lockedAt: Date | null;
  lockedBy: string | null;
  progress: JobProgress;
  reasonCode?: string | null;
  lastError: string | null;
  payload: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
};

export function isJobType(value: string): value is JobType {
  return (JOB_TYPES as readonly string[]).includes(value);
}

export function enqueueAllowed(type: JobType): boolean {
  return type === "noop";
}

export function backoffMs(attempts: number): number {
  const step = Math.max(1, attempts);
  return Math.min(15 * 60 * 1000, 30_000 * 2 ** (step - 1));
}

export function publicJob(job: JobRecord): {
  jobId: string;
  type: JobType;
  status: JobStatus;
  targetId: string;
  attempts: number;
  progress: JobProgress;
  reasonCode: string | null;
  lastError: string | null;
  createdAt: string;
  finishedAt: string | null;
} {
  return {
    jobId: job.jobId,
    type: job.type,
    status: job.status,
    targetId: job.targetId,
    attempts: job.attempts,
    progress: job.progress,
    reasonCode: job.status === "failed" ? job.reasonCode ?? "job_failed" : null,
    lastError: job.status === "failed" ? publicFailure(job) : null,
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt === null ? null : job.finishedAt.toISOString(),
  };
}

function publicFailure(job: JobRecord): string {
  const text = job.lastError ?? "";
  if (text.length > 0 && text.length <= 240 && !/econn|mongo|stack|json|token|password|secret/i.test(text)) {
    return text;
  }
  return feedbackEntry(job.reasonCode ?? "job_failed").message;
}
