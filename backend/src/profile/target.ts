import { randomUUID } from "node:crypto";

import type { ProfileFields, TargetFields } from "./schema";

export type ClientProfile = ProfileFields & TargetFields & {
  targetId: string;
  hasLogo: boolean;
  ignoreRobots: boolean;
  updatedAt: string;
};

export function createProfile(fields: ProfileFields, target: TargetFields, now: Date): ClientProfile {
  return { ...fields, ...target, targetId: randomUUID(), hasLogo: false, ignoreRobots: false, updatedAt: now.toISOString() };
}

export function applyProfileUpdate(current: ClientProfile, fields: ProfileFields, now: Date): ClientProfile {
  return {
    ...current,
    ...fields,
    siteUrl: current.siteUrl,
    repoOwner: current.repoOwner,
    repoName: current.repoName,
    defaultBranch: current.defaultBranch,
    contentRoot: current.contentRoot,
    installationId: current.installationId,
    targetId: current.targetId,
    hasLogo: current.hasLogo,
    ignoreRobots: current.ignoreRobots === true,
    updatedAt: now.toISOString(),
  };
}

export function sameTargetTuple(current: TargetFields, next: TargetFields): boolean {
  return current.siteUrl === next.siteUrl
    && current.repoOwner === next.repoOwner
    && current.repoName === next.repoName
    && current.defaultBranch === next.defaultBranch
    && current.contentRoot === next.contentRoot
    && current.installationId === next.installationId;
}

export type TargetChange =
  | { ok: true; profile: ClientProfile }
  | { ok: false; message: string };

export function changeTarget(current: ClientProfile, next: TargetFields, confirmHost: string, now: Date): TargetChange {
  if (sameTargetTuple(current, next)) {
    return { ok: false, message: "The target is unchanged." };
  }
  let host: string;
  try {
    host = new URL(next.siteUrl).host.toLowerCase();
  } catch {
    return { ok: false, message: "Enter an http or https URL." };
  }
  if (confirmHost.trim().toLowerCase() !== host) {
    return { ok: false, message: `Type ${host} to confirm the new target.` };
  }
  return {
    ok: true,
    profile: {
      ...current,
      ...next,
      targetId: randomUUID(),
      updatedAt: now.toISOString(),
    },
  };
}

export type CrawlRef = { targetId: string; finishedAt: string };

export function previousForComparison<T extends CrawlRef>(current: CrawlRef, runs: readonly T[]): T | null {
  const earlier = runs.filter((run) => run.targetId === current.targetId && run.finishedAt < current.finishedAt);
  earlier.sort((left, right) => right.finishedAt.localeCompare(left.finishedAt));
  return earlier[0] ?? null;
}
