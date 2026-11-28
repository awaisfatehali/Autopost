import { lineDiff } from "./diff";
import { contentHash, type FixJob } from "./state";

export function publicFix(job: FixJob) {
  return fixBody(job, job.files.map((file) => ({ path: file.path, lines: lineDiff(file.before, file.after).lines })));
}

export function publicFixSummary(job: FixJob) {
  return fixBody(job, job.files.map((file) => ({ path: file.path, lines: [] })));
}

function fixBody(job: FixJob, files: { path: string; lines: ReturnType<typeof lineDiff>["lines"] }[]) {
  return {
    fixId: job.fixId,
    targetId: job.targetId,
    ruleId: job.ruleId,
    state: job.state,
    pages: job.pages,
    folds: job.folds,
    files,
    proposal: job.proposal,
    approvedHash: job.approvedHash,
    contentHash: contentHash(job.files),
    branch: job.branch,
    pullNumber: job.pullNumber,
    pullUrl: job.pullUrl,
    mergeSha: job.mergeSha,
    revertUrl: job.revertUrl,
    warnings: job.warnings,
    failure: job.failure,
    confirmation: job.confirmation,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export function auditDetails(job: FixJob, extra: Record<string, string | number | null> = {}) {
  return {
    fixId: job.fixId,
    ruleId: job.ruleId,
    state: job.state,
    hash: extra.hash ?? job.approvedHash,
    pullNumber: job.pullNumber,
    ...extra,
  };
}
