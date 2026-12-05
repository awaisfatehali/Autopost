import path from "node:path";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { randomUUID } from "node:crypto";

import { closeDb, getDb } from "../src/db";
import { loadEnv } from "../src/env";
import { loadEnvFile } from "../src/env-file";
import { installationTransport } from "../src/github/token";
import { createGithubWrite, fixBranch } from "../src/github/write";
import { readProfile } from "../src/store";

loadEnvFile(path.resolve(__dirname, "../.env"));

async function main(): Promise<void> {
  const env = loadEnv();
  const db = await getDb();
  const profile = await readProfile(db);
  if (profile === null || profile.installationId.length === 0) {
    throw new Error("Save the client profile and GitHub installation id first.");
  }
  const expected = `${profile.repoOwner}/${profile.repoName}`;
  const prompt = readline.createInterface({ input, output });
  const typed = (await prompt.question(`Type the repository name (${expected}) to continue: `)).trim();
  prompt.close();
  if (typed !== expected) {
    throw new Error("The typed repository name does not match the saved target. Nothing was created.");
  }
  const minted = await installationTransport(env, profile.installationId);
  if (!minted.ok) {
    throw new Error(minted.message);
  }
  const write = createGithubWrite(minted.transport);
  const branch = fixBranch("smoke", randomUUID());
  let created = false;
  let number: number | null = null;
  try {
    const head = await fetchHead(minted.transport, profile.repoOwner, profile.repoName, profile.defaultBranch);
    const made = await write.createBranch(profile.repoOwner, profile.repoName, branch, profile.defaultBranch, head.sha);
    if (!made.ok) {
      throw new Error(made.message);
    }
    created = true;
    const committed = await write.commitFiles({
      owner: profile.repoOwner,
      repo: profile.repoName,
      branch,
      defaultBranch: profile.defaultBranch,
      parentSha: head.sha,
      treeSha: head.treeSha,
      message: "Add a smoke-test note",
      files: [{ path: "docs/autopost-smoke.txt", content: "AutoPost AI smoke test. This file is safe to delete.\n" }],
    });
    if (!committed.ok) {
      throw new Error(committed.message);
    }
    const opened = await write.openPullRequest({
      owner: profile.repoOwner,
      repo: profile.repoName,
      branch,
      defaultBranch: profile.defaultBranch,
      title: "Smoke test",
      body: "This pull request checks that the app can open and close a branch. Merging is not required.",
    });
    if (!opened.ok) {
      throw new Error(opened.message);
    }
    number = opened.pull.number;
    const state = await write.pullRequest(profile.repoOwner, profile.repoName, opened.pull.number);
    if (!state.ok || state.state !== "open") {
      throw new Error("The smoke pull request was not open.");
    }
    output.write(`Opened ${opened.pull.url}\n`);
  } finally {
    if (number !== null) {
      await write.closePullRequest(profile.repoOwner, profile.repoName, number, branch, profile.defaultBranch);
    } else if (created) {
      await write.deleteBranch(profile.repoOwner, profile.repoName, branch, profile.defaultBranch);
    }
    await closeDb();
  }
  output.write("The smoke pull request was closed and the branch was deleted.\n");
}

async function fetchHead(transport: Parameters<typeof createGithubWrite>[0], owner: string, repo: string, branch: string): Promise<{ sha: string; treeSha: string }> {
  const { createGithubRead } = await import("../src/github/read");
  const head = await createGithubRead(transport).branchHead(owner, repo, branch);
  if (!head.ok) {
    throw new Error(head.message);
  }
  return head;
}

main().catch((error: unknown) => {
  output.write(`${error instanceof Error ? error.message : "The smoke test stopped."}\n`);
  process.exitCode = 1;
});
