import { Resolver, type SrvRecord } from "node:dns";

import { MongoClient, type Db } from "mongodb";

import { ensureCrawlIndexes } from "./crawl/persist";
import { ensureSocialIndexes } from "./social/service";
import { loadEnv } from "./env";

let client: MongoClient | null = null;
let connecting: Promise<Db> | null = null;
let lastOk = 0;

export const SERVER_SELECTION_MS = 12_000;

export function mongoOptions(): { serverSelectionTimeoutMS: number; connectTimeoutMS: number; family: 4 } {
  return { serverSelectionTimeoutMS: SERVER_SELECTION_MS, connectTimeoutMS: SERVER_SELECTION_MS, family: 4 };
}

export function primeDb(): void {
  void getDb().catch(() => undefined);
}

export async function getDb(): Promise<Db> {
  try {
    return await ready();
  } catch (error) {
    if (!mongoNetwork(error)) {
      throw error;
    }
    releaseDb();
    return ready();
  }
}

async function ready(): Promise<Db> {
  const db = await connect();
  if (Date.now() - lastOk < 20_000) {
    return db;
  }
  await db.command({ ping: 1 });
  lastOk = Date.now();
  return db;
}

function connect(): Promise<Db> {
  if (client !== null) {
    return Promise.resolve(client.db());
  }
  if (connecting === null) {
    connecting = open().catch((error: unknown) => {
      connecting = null;
      client = null;
      throw error;
    });
  }
  return connecting;
}

export function releaseDb(): void {
  const previous = client;
  client = null;
  connecting = null;
  lastOk = 0;
  void previous?.close().catch(() => undefined);
}

const FALLBACK_DNS = ["1.1.1.1", "8.8.8.8"];

export function dnsLookupFailed(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error ? (error as { code?: unknown }).code : "";
  return code === "EBADRESP" || code === "ESERVFAIL" || code === "ETIMEOUT" || code === "ECONNREFUSED" || code === "EAI_AGAIN" || code === "ENOTFOUND";
}

function mongoNetwork(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  return (name.startsWith("Mongo") && name !== "MongoServerError") || dnsLookupFailed(error);
}

async function open(): Promise<Db> {
  const env = loadEnv();
  const uri = await standardMongoUri(env.mongoUri);
  const next = new MongoClient(uri, mongoOptions());
  await next.connect();
  client = next;
  const db = next.db();
  await ensureIndexes(db);
  return db;
}

export async function ensureIndexes(db: Db): Promise<void> {
  await db.collection("admins").createIndex({ email: 1 }, { unique: true });
  await db.collection("sessions").createIndex({ tokenHash: 1 }, { unique: true });
  await db.collection("sessions").createIndex({ expiresAt: 1 });
  await db.collection("jobs").createIndex({ status: 1, runAt: 1 });
  await db.collection("audit_logs").createIndex({ at: -1 });
  await db.collection("audit_logs").createIndex({ action: 1, at: -1 });
  await db.collection("ai_usage").createIndex({ at: -1 });
  await db.collection("ai_usage").createIndex({ task: 1, at: -1 });
  await db.collection("fix_jobs").createIndex({ targetId: 1, ruleId: 1 }, { unique: true });
  await db.collection("fix_jobs").createIndex({ state: 1, updatedAt: -1 });
  await db.collection("site_scans").createIndex({ targetId: 1 }, { unique: true });
  await db.collection("content_drafts").createIndex({ draftId: 1 }, { unique: true });
  await db.collection("content_drafts").createIndex({ targetId: 1, kind: 1, updatedAt: -1 });
  await ensureCrawlIndexes(db);
  await ensureSocialIndexes(db);
}

export function mongodbSrvToStandard(uri: string, records: SrvRecord[], txt: string): string {
  const parsed = new URL(uri);
  const params = new URLSearchParams(parsed.search);
  for (const [key, value] of new URLSearchParams(txt)) {
    if (!params.has(key)) {
      params.set(key, value);
    }
  }
  if (!params.has("tls") && !params.has("ssl")) {
    params.set("tls", "true");
  }
  if (!params.has("authSource")) {
    params.set("authSource", "admin");
  }
  const user = encodeURIComponent(decodeURIComponent(parsed.username));
  const pass = encodeURIComponent(decodeURIComponent(parsed.password));
  const auth = parsed.username.length > 0 ? `${user}:${pass}@` : "";
  const hosts = records.map((record) => `${record.name}:${record.port}`).join(",");
  const path = parsed.pathname.length > 0 ? parsed.pathname : "/";
  const query = params.toString();
  return `mongodb://${auth}${hosts}${path}${query.length > 0 ? `?${query}` : ""}`;
}

async function standardMongoUri(uri: string): Promise<string> {
  if (!uri.startsWith("mongodb+srv://")) {
    return uri;
  }
  const hostname = new URL(uri).hostname;
  try {
    const found = await dnsWithin(lookupSrv(hostname), 4_000);
    if (found.records.length > 0) {
      return mongodbSrvToStandard(uri, found.records, found.txt);
    }
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "MongoServerSelectionError";
    if (!dnsLookupFailed(error) && !timedOut) {
      throw error;
    }
  }
  const found = await dnsWithin(lookupSrv(hostname, FALLBACK_DNS), 4_000);
  if (found.records.length === 0) {
    throw databaseDown();
  }
  return mongodbSrvToStandard(uri, found.records, found.txt);
}

function lookupSrv(hostname: string, servers?: readonly string[]): Promise<{ records: SrvRecord[]; txt: string }> {
  const resolver = new Resolver();
  if (servers !== undefined) {
    resolver.setServers([...servers]);
  }
  const records = new Promise<SrvRecord[]>((resolve, reject) => {
    resolver.resolveSrv(`_mongodb._tcp.${hostname}`, (error, found) => {
      if (error) reject(error);
      else resolve(found);
    });
  });
  const txt = new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve(""), 1_000);
    resolver.resolveTxt(hostname, (error, found) => {
      clearTimeout(timer);
      if (error || found === undefined) resolve("");
      else resolve(found.map((row) => row.join("")).join(""));
    });
  });
  return Promise.all([records, txt]).then(([found, text]) => ({ records: found, txt: text }));
}

function dnsWithin<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(databaseDown()), ms);
    work.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function databaseDown(): Error {
  const error = new Error("The database did not respond in time.");
  error.name = "MongoServerSelectionError";
  return error;
}

export async function closeDb(): Promise<void> {
  const previous = client;
  client = null;
  connecting = null;
  lastOk = 0;
  await previous?.close();
}
