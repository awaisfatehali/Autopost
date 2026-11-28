import { lineDiff } from "./diff";
import { branchAllowed, createGithubWrite, fixBranch, pullBody, type OpenedPull } from "../github/write";
import type { GithubFailure, GithubTransport } from "../github/http";
import type { FixJob } from "./state";

const opening = new Set<string>();

export async function openOrUpdate(input: {
  transport: GithubTransport;
  owner: string;
  repo: string;
  defaultBranch: string;
  headSha: string;
  treeSha: string;
  job: FixJob;
  problem: string;
}): Promise<{ ok: true; pull: OpenedPull; createdBranch: boolean } | GithubFailure> {
  const key = `${input.job.targetId}:${input.job.ruleId}`;
  if (opening.has(key)) {
    return { ok: false, code: "rejected", message: "A pull request for this fix is already being opened." };
  }
  opening.add(key);
  try {
    return await openOnce(input);
  } finally {
    opening.delete(key);
  }
}

async function openOnce(input: {
  transport: GithubTransport;
  owner: string;
  repo: string;
  defaultBranch: string;
  headSha: string;
  treeSha: string;
  job: FixJob;
  problem: string;
}): Promise<{ ok: true; pull: OpenedPull; createdBranch: boolean } | GithubFailure> {
  const write = createGithubWrite(input.transport);
  const branch = input.job.branch ?? fixBranch(input.job.ruleId, input.job.fixId);
  const refused = branchAllowed(branch, input.defaultBranch);
  if (refused !== null) {
    return { ok: false, code: "rejected", message: refused };
  }
  const files = input.job.files.map((file) => ({ path: file.path, content: file.after }));
  if (input.job.pullNumber === null) {
    const created = await write.createBranch(input.owner, input.repo, branch, input.defaultBranch, input.headSha);
    if (!created.ok) {
      return created;
    }
    const committed = await write.commitFiles({
      owner: input.owner,
      repo: input.repo,
      branch,
      defaultBranch: input.defaultBranch,
      parentSha: input.headSha,
      treeSha: input.treeSha,
      message: `Fix ${input.job.ruleId}`,
      files,
    });
    if (!committed.ok) {
      await write.deleteBranch(input.owner, input.repo, branch, input.defaultBranch);
      return committed;
    }
    const opened = await write.openPullRequest({
      owner: input.owner,
      repo: input.repo,
      branch,
      defaultBranch: input.defaultBranch,
      title: `Fix ${input.job.ruleId}`,
      body: pullBody({
        problem: input.problem,
        change: "The approved HTML edits on the selected pages.",
        pages: input.job.pages,
        check: "Open the diff and confirm only the intended tags or text changed.",
      }),
    });
    if (!opened.ok) {
      await write.deleteBranch(input.owner, input.repo, branch, input.defaultBranch);
      return opened;
    }
    return { ok: true, pull: opened.pull, createdBranch: true };
  }
  const committed = await write.commitFiles({
    owner: input.owner,
    repo: input.repo,
    branch,
    defaultBranch: input.defaultBranch,
    parentSha: input.headSha,
    treeSha: input.treeSha,
    message: `Update ${input.job.ruleId}`,
    files,
  });
  if (!committed.ok) {
    return committed;
  }
  return {
    ok: true,
    createdBranch: false,
    pull: { number: input.job.pullNumber, url: input.job.pullUrl ?? "", branch },
  };
}

export async function revertFix(input: {
  transport: GithubTransport;
  owner: string;
  repo: string;
  defaultBranch: string;
  headSha: string;
  treeSha: string;
  job: FixJob;
  current: { path: string; text: string }[];
}): Promise<{ ok: true; url: string } | GithubFailure | { ok: false; code: "conflict"; message: string; diff: string }> {
  for (const file of input.job.files) {
    const live = input.current.find((item) => item.path === file.path);
    if (live === undefined || live.text !== file.after) {
      return {
        ok: false,
        code: "conflict",
        message: "This cannot be undone cleanly because the file changed after the merge. Here is what to change by hand.",
        diff: lineDiff(file.after, file.before).lines.map((line) => `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}${line.text}`).join("\n"),
      };
    }
  }
  const write = createGithubWrite(input.transport);
  const branch = fixBranch(`${input.job.ruleId}-undo`, input.job.fixId);
  const created = await write.createBranch(input.owner, input.repo, branch, input.defaultBranch, input.headSha);
  if (!created.ok) {
    return created;
  }
  const committed = await write.commitFiles({
    owner: input.owner,
    repo: input.repo,
    branch,
    defaultBranch: input.defaultBranch,
    parentSha: input.headSha,
    treeSha: input.treeSha,
    message: `Revert ${input.job.ruleId}`,
    files: input.job.files.map((file) => ({ path: file.path, content: file.before })),
  });
  if (!committed.ok) {
    await write.deleteBranch(input.owner, input.repo, branch, input.defaultBranch);
    return committed;
  }
  const opened = await write.openPullRequest({
    owner: input.owner,
    repo: input.repo,
    branch,
    defaultBranch: input.defaultBranch,
    title: `Undo ${input.job.ruleId}`,
    body: pullBody({
      problem: "The merged fix should be undone.",
      change: "Restores the stored original file contents.",
      pages: input.job.pages,
      check: "Confirm the diff matches the original pages.",
    }),
  });
  if (!opened.ok) {
    await write.deleteBranch(input.owner, input.repo, branch, input.defaultBranch);
    return opened;
  }
  return { ok: true, url: opened.pull.url };
}
