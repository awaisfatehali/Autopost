import { failureOf, repoPath, type GithubFailure, type GithubTransport } from "./http";

export type InstallationPermissions = { contents: string; pullRequests: string };

export function permissionsAllowWrite(permissions: InstallationPermissions): boolean {
  return permissions.contents === "write" && permissions.pullRequests === "write";
}

export function readPermissions(body: unknown): InstallationPermissions | null {
  if (typeof body !== "object" || body === null || !("permissions" in body)) {
    return null;
  }
  const permissions = body.permissions;
  if (typeof permissions !== "object" || permissions === null) {
    return null;
  }
  const record = permissions as Record<string, unknown>;
  const contents = record.contents;
  const pullRequests = record.pull_requests;
  if (typeof contents !== "string" || typeof pullRequests !== "string") {
    return null;
  }
  return { contents, pullRequests };
}

export function createGithubRead(transport: GithubTransport) {
  return {
    async installation(installationId: string): Promise<{ ok: true; permissions: InstallationPermissions } | GithubFailure> {
      const response = await transport({ method: "GET", path: `/app/installations/${encodeURIComponent(installationId)}` });
      const failure = failureOf(response);
      if (failure !== null) {
        return failure;
      }
      const permissions = readPermissions(response.body);
      if (permissions === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return installation permissions." };
      }
      return { ok: true, permissions };
    },
    async branchHead(owner: string, repo: string, branch: string): Promise<{ ok: true; sha: string; treeSha: string } | GithubFailure> {
      const ref = await transport({ method: "GET", path: repoPath(owner, repo, `/git/ref/heads/${encodeURIComponent(branch)}`) });
      const refFailure = failureOf(ref);
      if (refFailure !== null) {
        return refFailure;
      }
      const sha = shaOf(ref.body);
      if (sha === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return the branch head." };
      }
      const commit = await transport({ method: "GET", path: repoPath(owner, repo, `/git/commits/${sha}`) });
      const commitFailure = failureOf(commit);
      if (commitFailure !== null) {
        return commitFailure;
      }
      const treeSha = treeOf(commit.body);
      if (treeSha === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return the tree." };
      }
      return { ok: true, sha, treeSha };
    },
    async blobSha(owner: string, repo: string, filePath: string, ref: string): Promise<{ ok: true; sha: string; text: string } | GithubFailure> {
      const response = await transport({
        method: "GET",
        path: `${repoPath(owner, repo, `/contents/${filePath.split("/").map(encodeURIComponent).join("/")}`)}?ref=${encodeURIComponent(ref)}`,
      });
      const failure = failureOf(response);
      if (failure !== null) {
        return failure;
      }
      if (typeof response.body !== "object" || response.body === null) {
        return { ok: false, code: "unavailable", message: "GitHub did not return the file." };
      }
      const record = response.body as Record<string, unknown>;
      if (typeof record.sha !== "string") {
        return { ok: false, code: "unavailable", message: "GitHub did not return the file." };
      }
      const tooBig = typeof record.size === "number" && record.size > 1_000_000;
      if (tooBig || typeof record.content !== "string" || record.content.length === 0) {
        return readBlob(transport, owner, repo, record.sha);
      }
      return { ok: true, sha: record.sha, text: decodeBase64(record.content) };
    },
    async treeFiles(owner: string, repo: string, treeSha: string): Promise<{ ok: true; files: { path: string; sha: string; mode: "100644" | "100755" }[] } | GithubFailure> {
      const files: { path: string; sha: string; mode: "100644" | "100755" }[] = [];
      const pending = [treeSha];
      let calls = 0;
      while (pending.length > 0 && calls < 20) {
        const sha = pending.shift();
        if (sha === undefined) {
          break;
        }
        calls += 1;
        const response = await transport({ method: "GET", path: `${repoPath(owner, repo, `/git/trees/${sha}`)}?recursive=1` });
        const failure = failureOf(response);
        if (failure !== null) {
          return failure;
        }
        if (typeof response.body !== "object" || response.body === null || !("tree" in response.body) || !Array.isArray(response.body.tree)) {
          return { ok: false, code: "unavailable", message: "GitHub did not return the file list." };
        }
        const body = response.body as { tree: unknown[]; truncated?: boolean };
        for (const item of body.tree) {
          if (typeof item !== "object" || item === null) {
            continue;
          }
          const record = item as Record<string, unknown>;
          if (record.type === "tree" && body.truncated === true && typeof record.sha === "string") {
            pending.push(record.sha);
          }
          if (record.type !== "blob" || record.mode === "120000" || typeof record.path !== "string" || typeof record.sha !== "string") {
            continue;
          }
          files.push({ path: record.path, sha: record.sha, mode: record.mode === "100755" ? "100755" : "100644" });
        }
        if (body.truncated === true && pending.length === 0) {
          return { ok: false, code: "unavailable", message: "The repository file list was cut off. Narrow the content root and scan again." };
        }
      }
      if (pending.length > 0) {
        return { ok: false, code: "unavailable", message: "The repository file list was cut off. Narrow the content root and scan again." };
      }
      return { ok: true, files };
    },
  };
}

async function readBlob(transport: GithubTransport, owner: string, repo: string, sha: string): Promise<{ ok: true; sha: string; text: string } | GithubFailure> {
  const response = await transport({ method: "GET", path: repoPath(owner, repo, `/git/blobs/${sha}`) });
  const failure = failureOf(response);
  if (failure !== null) {
    return failure;
  }
  if (typeof response.body !== "object" || response.body === null) {
    return { ok: false, code: "unavailable", message: "GitHub did not return the file." };
  }
  const record = response.body as Record<string, unknown>;
  if (typeof record.content !== "string") {
    return { ok: false, code: "unavailable", message: "GitHub did not return the file." };
  }
  return { ok: true, sha, text: decodeBase64(record.content) };
}

function decodeBase64(content: string): string {
  return Buffer.from(content.replaceAll(/\s/g, ""), "base64").toString("utf8");
}

function shaOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("object" in body)) {
    return null;
  }
  const object = body.object;
  if (typeof object !== "object" || object === null || !("sha" in object) || typeof object.sha !== "string") {
    return null;
  }
  return object.sha;
}

function treeOf(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("tree" in body)) {
    return null;
  }
  const tree = body.tree;
  if (typeof tree !== "object" || tree === null || !("sha" in tree) || typeof tree.sha !== "string") {
    return null;
  }
  return tree.sha;
}
