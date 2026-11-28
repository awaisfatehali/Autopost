// The only module that creates branches, commits, pull requests, or merges.
// Commits go to an autopost branch. The default branch changes only when an admin merges that pull request.

import { failureOf, repoPath, type GithubFailure, type GithubTransport } from "./http";

export type FileChange = { path: string; content: string; mode?: "100644" | "100755" };
export type PullState = "open" | "closed" | "merged";

export type OpenedPull = { number: number; url: string; branch: string };

const BRANCH = /^autopost\/[a-z0-9][a-z0-9-]{0,48}$/;
const MERGE_METHODS = ["merge", "squash", "rebase"] as const;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function githubDetail(body: unknown): string {
  if (typeof body !== "object" || body === null || !("message" in body)) {
    return "";
  }
  const message = (body as { message?: unknown }).message;
  return typeof message === "string" ? message : "";
}

function mergedSha(body: unknown): string | null {
  const sha = recordString(body, "sha");
  const merged = typeof body === "object" && body !== null && "merged" in body && (body as { merged?: unknown }).merged === true;
  return merged && sha !== null ? sha : null;
}

function mergeGate(body: unknown): "ready" | "wait" | "conflict" | "blocked" | "behind" {
  if (typeof body !== "object" || body === null) {
    return "wait";
  }
  const record = body as Record<string, unknown>;
  const state = typeof record.mergeable_state === "string" ? record.mergeable_state : "";
  if (state === "dirty") return "conflict";
  if (state === "blocked" || state === "draft") return "blocked";
  if (state === "behind") return "behind";
  if (state === "unknown" || state.length === 0) {
    return record.mergeable === true ? "ready" : "wait";
  }
  if (record.mergeable === true || state === "clean" || state === "unstable" || state === "has_hooks") return "ready";
  if (record.mergeable === false) return "blocked";
  return "wait";
}

function mergeRefusal(gate: "conflict" | "blocked" | "behind" | "closed"): string {
  if (gate === "conflict") return "GitHub could not merge this pull request because it conflicts with the default branch.";
  if (gate === "blocked") return "GitHub could not merge this pull request. A required review or status check is still blocking it.";
  if (gate === "behind") return "GitHub could not merge this pull request because the default branch has new commits. Draft the fix again.";
  return "GitHub could not merge this pull request. Check for a conflict or a required review.";
}

export function fixBranch(ruleId: string, fixId: string): string {
  const rule = ruleId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24);
  const id = fixId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
  return `autopost/${rule.length > 0 ? rule : "fix"}-${id.length > 0 ? id : "change"}`;
}

export function branchAllowed(branch: string, defaultBranch: string): string | null {
  if (branch === defaultBranch || branch.length === 0) {
    return "The app never writes to the default branch.";
  }
  if (!BRANCH.test(branch)) {
    return "That branch name is not an autopost fix branch.";
  }
  return null;
}

export function pullBody(input: { problem: string; change: string; pages: string[]; check: string }): string {
  const pages = input.pages.map((page) => `- ${page}`).join("\n");
  return [
    "## What was wrong",
    input.problem,
    "",
    "## What changed",
    input.change,
    "",
    "## Pages",
    pages.length > 0 ? pages : "- The selected pages",
    "",
    "## How to check it",
    input.check,
    "",
    "Merging this pull request publishes the change.",
  ].join("\n");
}

export function createGithubWrite(transport: GithubTransport) {
  return {
    async createBranch(owner: string, repo: string, branch: string, defaultBranch: string, headSha: string): Promise<{ ok: true } | GithubFailure> {
      const refused = branchAllowed(branch, defaultBranch);
      if (refused !== null) {
        return { ok: false, code: "rejected", message: refused };
      }
      const response = await transport({
        method: "POST",
        path: repoPath(owner, repo, "/git/refs"),
        body: { ref: `refs/heads/${branch}`, sha: headSha },
      });
      return failureOf(response) ?? { ok: true };
    },
    async commitFiles(input: {
      owner: string;
      repo: string;
      branch: string;
      defaultBranch: string;
      parentSha: string;
      treeSha: string;
      message: string;
      files: FileChange[];
    }): Promise<{ ok: true; commitSha: string } | GithubFailure> {
      const refused = branchAllowed(input.branch, input.defaultBranch);
      if (refused !== null) {
        return { ok: false, code: "rejected", message: refused };
      }
      const current = await transport({ method: "GET", path: repoPath(input.owner, input.repo, `/git/ref/heads/${encodeURIComponent(input.branch)}`) });
      const currentFailure = failureOf(current);
      if (currentFailure !== null) {
        return currentFailure;
      }
      const currentSha = shaOfRef(current.body);
      if (currentSha !== null && currentSha !== input.parentSha) {
        return { ok: false, code: "rejected", message: "The fix branch changed after this draft. Draft the fix again." };
      }
      const blobs: { path: string; sha: string; mode: "100644" | "100755" }[] = [];
      for (const file of input.files) {
        const blob = await transport({
          method: "POST",
          path: repoPath(input.owner, input.repo, "/git/blobs"),
          body: { content: file.content, encoding: "utf-8" },
        });
        const failure = failureOf(blob);
        if (failure !== null) {
          return failure;
        }
        const sha = recordString(blob.body, "sha");
        if (sha === null) {
          return { ok: false, code: "unavailable", message: "GitHub did not return a blob." };
        }
        blobs.push({ path: file.path, sha, mode: file.mode === "100755" ? "100755" : "100644" });
      }
      const tree = await transport({
        method: "POST",
        path: repoPath(input.owner, input.repo, "/git/trees"),
        body: { base_tree: input.treeSha, tree: blobs.map((blob) => ({ path: blob.path, mode: blob.mode, type: "blob", sha: blob.sha })) },
      });
      const treeFailure = failureOf(tree);
      if (treeFailure !== null) {
        return treeFailure;
      }
      const treeSha = recordString(tree.body, "sha");
      if (treeSha === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return a tree." };
      }
      const commit = await transport({
        method: "POST",
        path: repoPath(input.owner, input.repo, "/git/commits"),
        body: { message: input.message, tree: treeSha, parents: [input.parentSha] },
      });
      const commitFailure = failureOf(commit);
      if (commitFailure !== null) {
        return commitFailure;
      }
      const commitSha = recordString(commit.body, "sha");
      if (commitSha === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return a commit." };
      }
      const updated = await transport({
        method: "PATCH",
        path: repoPath(input.owner, input.repo, `/git/refs/heads/${encodeURIComponent(input.branch)}`),
        body: { sha: commitSha, force: false },
      });
      return failureOf(updated) ?? { ok: true, commitSha };
    },
    async deleteBranch(owner: string, repo: string, branch: string, defaultBranch: string): Promise<{ ok: true } | GithubFailure> {
      const refused = branchAllowed(branch, defaultBranch);
      if (refused !== null) {
        return { ok: false, code: "rejected", message: refused };
      }
      const response = await transport({ method: "DELETE", path: repoPath(owner, repo, `/git/refs/heads/${encodeURIComponent(branch)}`) });
      return failureOf(response) ?? { ok: true };
    },
    async openPullRequest(input: {
      owner: string;
      repo: string;
      branch: string;
      defaultBranch: string;
      title: string;
      body: string;
    }): Promise<{ ok: true; pull: OpenedPull } | GithubFailure> {
      const refused = branchAllowed(input.branch, input.defaultBranch);
      if (refused !== null) {
        return { ok: false, code: "rejected", message: refused };
      }
      const response = await transport({
        method: "POST",
        path: repoPath(input.owner, input.repo, "/pulls"),
        body: { title: input.title, head: input.branch, base: input.defaultBranch, body: input.body },
      });
      const failure = failureOf(response);
      if (failure !== null) {
        return failure;
      }
      const number = recordNumber(response.body, "number");
      const url = recordString(response.body, "html_url");
      if (number === null || url === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return the pull request." };
      }
      await label(transport, input.owner, input.repo, number);
      return { ok: true, pull: { number, url, branch: input.branch } };
    },
    async closePullRequest(owner: string, repo: string, number: number, branch: string, defaultBranch: string): Promise<{ ok: true } | GithubFailure> {
      const closed = await transport({
        method: "PATCH",
        path: repoPath(owner, repo, `/pulls/${number}`),
        body: { state: "closed" },
      });
      const failure = failureOf(closed);
      if (failure !== null) {
        return failure;
      }
      return this.deleteBranch(owner, repo, branch, defaultBranch);
    },
    async mergePullRequest(owner: string, repo: string, number: number, branch: string, defaultBranch: string): Promise<{ ok: true; sha: string } | GithubFailure> {
      const refused = branchAllowed(branch, defaultBranch);
      if (refused !== null) {
        return { ok: false, code: "rejected", message: refused };
      }
      const path = repoPath(owner, repo, `/pulls/${number}/merge`);
      let method = 0;
      let waits = 0;
      let retried = false;
      while (method < MERGE_METHODS.length) {
        const response = await transport({
          method: "PUT",
          path,
          body: { merge_method: MERGE_METHODS[method] },
        });
        const sha = mergedSha(response.body);
        if (sha !== null) {
          return { ok: true, sha };
        }
        const detail = githubDetail(response.body);
        if (response.status >= 400 && response.status < 500 && /not allowed on this repository/i.test(detail)) {
          method += 1;
          retried = false;
          continue;
        }
        if (response.status !== 405 && response.status !== 409) {
          const failure = failureOf(response);
          if (failure !== null) {
            return failure;
          }
          return { ok: false, code: "unavailable", message: "GitHub did not merge the pull request." };
        }
        const viewed = await transport({ method: "GET", path: repoPath(owner, repo, `/pulls/${number}`) });
        const viewFailure = failureOf(viewed);
        if (viewFailure !== null) {
          return viewFailure;
        }
        const gate = mergeGate(viewed.body);
        if (gate === "conflict" || gate === "blocked" || gate === "behind") {
          return { ok: false, code: "rejected", message: mergeRefusal(gate) };
        }
        if (gate === "wait" && waits < 3) {
          waits += 1;
          await pause(700 * waits);
          continue;
        }
        if (gate === "ready") {
          if (!retried) {
            retried = true;
            continue;
          }
          if (method < MERGE_METHODS.length - 1) {
            method += 1;
            retried = false;
            continue;
          }
        }
        return { ok: false, code: "rejected", message: mergeRefusal("closed") };
      }
      return { ok: false, code: "rejected", message: "GitHub could not merge this pull request. This repository does not allow those merge styles." };
    },
    async pullRequest(owner: string, repo: string, number: number): Promise<{ ok: true; state: PullState; mergeSha: string | null } | GithubFailure> {
      const response = await transport({ method: "GET", path: repoPath(owner, repo, `/pulls/${number}`) });
      const failure = failureOf(response);
      if (failure !== null) {
        return failure;
      }
      if (typeof response.body !== "object" || response.body === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return the pull request." };
      }
      const record = response.body as Record<string, unknown>;
      const merged = record.merged === true;
      const state = merged ? "merged" : record.state === "closed" ? "closed" : "open";
      const mergeSha = typeof record.merge_commit_sha === "string" ? record.merge_commit_sha : null;
      return { ok: true, state, mergeSha };
    },
  };
}

async function label(transport: GithubTransport, owner: string, repo: string, number: number): Promise<void> {
  const response = await transport({
    method: "POST",
    path: repoPath(owner, repo, `/issues/${number}/labels`),
    body: { labels: ["autopost"] },
  });
  if (response.status === 404 || response.status === 422) {
    return;
  }
}

function shaOfRef(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("object" in body)) {
    return null;
  }
  const object = body.object;
  if (typeof object !== "object" || object === null || !("sha" in object) || typeof object.sha !== "string") {
    return null;
  }
  return object.sha;
}

function recordString(body: unknown, key: string): string | null {
  if (typeof body !== "object" || body === null || !(key in body)) {
    return null;
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

function recordNumber(body: unknown, key: string): number | null {
  if (typeof body !== "object" || body === null || !(key in body)) {
    return null;
  }
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "number" ? value : null;
}
