import { randomUUID } from "node:crypto";

import type { Collection, Db } from "mongodb";

import type { AppEnv } from "./env";
import type { AdminRecord } from "./auth/login";
import type { Role } from "./auth/gate";
import { hashToken } from "./auth/session";
import type { ClientProfile } from "./profile/target";
import type { JobRecord, JobType } from "./jobs/model";
import { phaseFailureAttempts } from "./jobs/run";
import type { AuditEntry } from "./logs/redact";
import { auditDocument } from "./logs/redact";
import type { SettingsRecord } from "./settings/schema";
import type { UsageEvent } from "./ai/call-model";

const PROFILE_ID = "client";
const SETTINGS_ID = "app";

export async function findAdmin(db: Db, email: string): Promise<AdminRecord | null> {
  const doc = await db.collection<AdminRecord>("admins").findOne({ email });
  return doc === null ? null : stripId(doc);
}

export async function sessionUser(db: Db, token: string, secret: string, now: Date): Promise<{ adminId: string; email: string; role: Role; sessionId: string } | null> {
  const doc = await db.collection<{
    sessionId: string;
    tokenHash: string;
    adminId: string;
    email: string;
    role: Role;
    expiresAt: Date;
    revokedAt: Date | null;
  }>("sessions").findOne({ tokenHash: hashToken(token, secret), revokedAt: null });
  if (doc === null || doc.expiresAt.getTime() <= now.getTime()) {
    return null;
  }
  return { sessionId: doc.sessionId, adminId: doc.adminId, email: doc.email, role: doc.role };
}

export async function revokeSession(db: Db, token: string, secret: string, now: Date): Promise<void> {
  await db.collection("sessions").updateOne({ tokenHash: hashToken(token, secret) }, { $set: { revokedAt: now } });
}

export async function readProfile(db: Db): Promise<ClientProfile | null> {
  const doc = await db.collection<ClientProfile & { recordId: string }>("profiles").findOne({ recordId: PROFILE_ID });
  return doc === null ? null : withoutMongo(doc);
}

export async function writeProfile(db: Db, profile: ClientProfile): Promise<void> {
  await db.collection("profiles").updateOne({ recordId: PROFILE_ID }, { $set: { ...profile, recordId: PROFILE_ID } }, { upsert: true });
}

export async function writeLogo(db: Db, contentType: string, bytes: Buffer): Promise<void> {
  await db.collection("logos").updateOne({ recordId: PROFILE_ID }, { $set: { recordId: PROFILE_ID, contentType, bytes } }, { upsert: true });
  await db.collection("profiles").updateOne({ recordId: PROFILE_ID }, { $set: { hasLogo: true } });
}

export async function readLogo(db: Db): Promise<{ contentType: string; bytes: Buffer } | null> {
  const doc = await db.collection<{ recordId: string; contentType: string; bytes: Buffer }>("logos").findOne({ recordId: PROFILE_ID });
  if (doc === null) {
    return null;
  }
  return { contentType: doc.contentType, bytes: doc.bytes };
}

export async function readSettings(db: Db): Promise<SettingsRecord | null> {
  const doc = await db.collection<SettingsRecord & { recordId: string }>("settings").findOne({ recordId: SETTINGS_ID });
  return doc === null ? null : withoutMongo(doc);
}

export async function writeSettings(db: Db, settings: SettingsRecord): Promise<void> {
  await db.collection("settings").updateOne({ recordId: SETTINGS_ID }, { $set: { ...settings, recordId: SETTINGS_ID } }, { upsert: true });
}

export async function writeSocialStarts(db: Db, starts: string[]): Promise<void> {
  await db.collection("settings").updateOne({ recordId: SETTINGS_ID }, { $set: { "autopost.social.starts": starts } });
}

export async function insertJob(db: Db, type: JobType, targetId: string, payload: Record<string, unknown>, now: Date): Promise<JobRecord> {
  const job: JobRecord = {
    jobId: randomUUID(),
    type,
    status: "queued",
    targetId,
    attempts: 0,
    maxAttempts: phaseFailureAttempts(type),
    runAt: now,
    lockedAt: null,
    lockedBy: null,
    progress: { percent: 0, message: "Waiting." },
    lastError: null,
    payload,
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
  };
  await jobs(db).insertOne(job);
  return job;
}

export async function listJobs(db: Db): Promise<JobRecord[]> {
  return jobs(db).find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(20).toArray();
}

export async function insertAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.collection("audit_logs").insertOne(auditDocument(entry));
}

export async function listAudit(db: Db, filter: { action?: string; from?: Date; to?: Date }): Promise<AuditEntry[]> {
  const query: Record<string, unknown> = {};
  if (filter.action !== undefined && filter.action.length > 0) {
    query.action = filter.action;
  }
  if (filter.from !== undefined || filter.to !== undefined) {
    query.at = {
      ...(filter.from === undefined ? {} : { $gte: filter.from }),
      ...(filter.to === undefined ? {} : { $lte: filter.to }),
    };
  }
  const rows = await db.collection<AuditEntry>("audit_logs").find(query, { projection: { _id: 0 } }).sort({ at: -1 }).limit(100).toArray();
  return rows;
}

export async function insertUsage(db: Db, event: UsageEvent, at: Date): Promise<void> {
  await db.collection("ai_usage").insertOne({
    task: event.task,
    model: event.model,
    status: event.status,
    promptTokens: event.usage.promptTokens,
    completionTokens: event.usage.completionTokens,
    cost: event.usage.cost,
    costState: event.usage.costState,
    tokenState: event.usage.tokenState,
    at,
  });
}

export type UsageRow = {
  task: string;
  model: string;
  status: string;
  promptTokens: number | null;
  completionTokens: number | null;
  cost: number | null;
  costState: "known" | "unknown";
  tokenState: "known" | "unknown";
  at: Date;
};

export async function listUsage(db: Db, filter: { task?: string; from?: Date; to?: Date }): Promise<UsageRow[]> {
  const query: Record<string, unknown> = {};
  if (filter.task !== undefined && filter.task.length > 0) {
    query.task = filter.task;
  }
  if (filter.from !== undefined || filter.to !== undefined) {
    query.at = {
      ...(filter.from === undefined ? {} : { $gte: filter.from }),
      ...(filter.to === undefined ? {} : { $lte: filter.to }),
    };
  }
  return db.collection<UsageRow>("ai_usage").find(query, { projection: { _id: 0 } }).sort({ at: -1 }).limit(100).toArray();
}

export async function monthUsage(db: Db, now: Date): Promise<{ task: string; tokens: number; cost: number; unknownCost: number }[]> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await db.collection<UsageRow>("ai_usage").find({ at: { $gte: start, $lte: now } }).toArray();
  const grouped = new Map<string, { tokens: number; cost: number; unknownCost: number }>();
  for (const row of rows) {
    const current = grouped.get(row.task) ?? { tokens: 0, cost: 0, unknownCost: 0 };
    if (row.tokenState === "known") {
      current.tokens += (row.promptTokens ?? 0) + (row.completionTokens ?? 0);
    }
    if (row.costState === "known") {
      current.cost += row.cost ?? 0;
    } else {
      current.unknownCost += 1;
    }
    grouped.set(row.task, current);
  }
  return [...grouped.entries()].map(([task, totals]) => ({ task, ...totals }));
}

export async function budgetFromUsage(db: Db, now: Date, tokenLimit: number, costLimit: number): Promise<{ usedTokens: number; usedCost: number; tokenLimit: number; costLimit: number }> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rows = await db.collection<UsageRow>("ai_usage").find({ at: { $gte: start, $lte: now } }).toArray();
  let usedTokens = 0;
  let usedCost = 0;
  for (const row of rows) {
    if (row.tokenState === "known") {
      usedTokens += (row.promptTokens ?? 0) + (row.completionTokens ?? 0);
    }
    if (row.costState === "known") {
      usedCost += row.cost ?? 0;
    }
  }
  return { usedTokens, usedCost, tokenLimit, costLimit };
}

export function jobs(db: Db): Collection<JobRecord> {
  return db.collection<JobRecord>("jobs");
}

function withoutMongo<T extends { recordId?: string }>(doc: T): Omit<T, "recordId" | "_id"> {
  const copy = { ...doc } as T & { _id?: unknown; recordId?: string };
  delete copy._id;
  delete copy.recordId;
  return copy;
}

function stripId<T extends { _id?: unknown }>(doc: T): T {
  const copy = { ...doc };
  delete copy._id;
  return copy;
}

export function adminStore(db: Db) {
  return {
    findByEmail: (email: string) => findAdmin(db, email),
    saveFailure: async (adminId: string, attempts: number, lockUntil: Date | null) => {
      await db.collection("admins").updateOne({ adminId }, { $set: { failedLoginAttempts: attempts, lockUntil } });
    },
    saveSuccess: async (adminId: string, at: Date) => {
      await db.collection("admins").updateOne({ adminId }, { $set: { failedLoginAttempts: 0, lockUntil: null, lastLoginAt: at } });
    },
    createSession: async (input: { sessionId: string; tokenHash: string; adminId: string; email: string; role: Role; expiresAt: Date }) => {
      await db.collection("sessions").insertOne({ ...input, revokedAt: null, createdAt: new Date() });
    },
  };
}

export function bearerToken(header: string | undefined): string | null {
  if (header === undefined || !header.startsWith("Bearer ")) {
    return null;
  }
  const token = header.slice("Bearer ".length).trim();
  return token.length === 0 ? null : token;
}

export async function currentUser(token: string | null, env: AppEnv, db: Db): Promise<{ adminId: string; email: string; role: Role; sessionId: string } | null> {
  if (token === null) {
    return null;
  }
  return sessionUser(db, token, env.sessionSecret, new Date());
}
