import { createHash } from "node:crypto";

export type FixState = "draft" | "approved" | "pr_open" | "merged" | "closed" | "reverted" | "failed";

export type FixFile = {
  path: string;
  blobSha: string;
  beforeHash: string;
  afterHash: string;
  before: string;
  after: string;
};

export type FixJob = {
  fixId: string;
  targetId: string;
  ruleId: string;
  state: FixState;
  pages: string[];
  files: FixFile[];
  approvedHash: string | null;
  branch: string | null;
  pullNumber: number | null;
  pullUrl: string | null;
  mergeSha: string | null;
  revertUrl: string | null;
  folds: string[];
  proposal: string | null;
  warnings: string[];
  failure: string | null;
  confirmation: "fixed" | "unconfirmed" | null;
  syncedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export function contentHash(files: { path: string; after: string }[]): string {
  return createHash("sha256").update(files.map((file) => `${file.path}\n${file.after}`).join("\n")).digest("hex");
}

export function fileHash(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function approve(job: FixJob, hash: string): FixJob | { error: string } {
  if (job.state !== "draft" && job.state !== "approved") {
    return { error: "This fix is no longer a draft." };
  }
  if (hash !== contentHash(job.files)) {
    return { error: "Approve the version you just reviewed." };
  }
  return { ...job, state: "approved", approvedHash: hash, failure: null };
}

export function editDraft(job: FixJob, files: FixFile[]): FixJob {
  const next = { ...job, files, approvedHash: null, failure: null };
  if (job.state === "approved" || job.state === "draft") {
    return { ...next, state: "draft" };
  }
  return next;
}

export function markFailed(job: FixJob, reason: string): FixJob {
  return { ...job, state: "failed", failure: reason };
}
