import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";

import { callModel, type UsageEvent } from "../ai/call-model";
import { buildStoredContext, getFacts, getRun } from "../crawl/site-data";
import { DEFAULT_COST_BUDGET, DEFAULT_MAX_TOKENS, DEFAULT_TIMEOUTS, DEFAULT_TOKEN_BUDGET } from "../ai/constants";
import type { AppEnv } from "../env";
import { fileHash, type FixFile, type FixJob } from "../fix/state";
import { overCap } from "../fix/paths";
import { lineDiff } from "../fix/diff";
import { budgetFromUsage, insertAudit, insertJob, insertUsage, readProfile, readSettings } from "../store";
import { addKnownUsage } from "../ai/usage";
import { resolveTask } from "../ai/resolve";
import type { ContentDraft, PageType } from "./draft";
import { applyEdit, approvalBlock, assembleDraft, chipFor, contentAudit, draftHash, draftInstructions, type CheckContext } from "./draft";
import { fillTemplate, insertBlogEntry, insertSitemapEntry, jsonLd, pageUrl, rewriteRelativeUrls } from "./compose";
import { publicFetcher } from "./fetch-page";
import { openAiResearch } from "./openrouter-search";
import { researchBrief, type ResearchNote } from "./research";
import { contentPath, indexHref, onTopic, profileTopicIdeas, siteStructure, slugFrom, unusedTopics } from "./structure";
import { pageCap } from "./similarity";
import { scanReady, type SiteScan } from "../scan/map";
import { createGithubRead } from "../github/read";
import { installationTransport } from "../github/token";

const drafts = (db: Db) => db.collection<ContentDraft>("content_drafts");
const scans = (db: Db) => db.collection<SiteScan>("site_scans");
const fixes = (db: Db) => db.collection<FixJob>("fix_jobs");

export async function listContent(db: Db, kind: "blog" | "page"): Promise<{ drafts: PublicDraft[]; services: string[]; areas: string[] }> {
  const profile = await readProfile(db);
  const rows = profile === null ? [] : await drafts(db).find({ targetId: profile.targetId, kind }, { projection: { _id: 0 } }).sort({ updatedAt: -1 }).limit(30).toArray();
  const linked = await Promise.all(rows.map(async (row) => publicDraft(row, row.fixId === null ? null : await fixes(db).findOne({ fixId: row.fixId }, { projection: { _id: 0, state: 1 } }))));
  return { drafts: linked, services: profile?.services ?? [], areas: profile?.serviceAreas ?? [] };
}

export async function suggestTopics(db: Db, env: AppEnv, actor: string, now: Date): Promise<{ ok: true; topics: string[] } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, message: "Save the client profile first." };
  }
  const crawl = await crawlRows(db, profile.targetId);
  const settings = await readSettings(db);
  const budget = await budgetFromUsage(db, now, settings?.tokenBudget ?? DEFAULT_TOKEN_BUDGET, settings?.costBudget ?? DEFAULT_COST_BUDGET);
  const researchTask = resolveTask(env, settings, "research");
  const researched = await researchBrief({
    topic: [profile.businessName, ...profile.services.slice(0, 2)].filter((item) => item.trim().length > 0).join(" "),
    sourceUrls: [...profile.competitorUrls, ...profile.sourceUrls],
    provider: openAiResearch({ model: researchTask.model, apiKey: env.aiApiKey ?? "", baseUrl: env.aiBaseUrl, timeoutMs: researchTask.timeoutMs }),
    fetchPage: publicFetcher(env),
    budget,
    now,
  });
  await recordUsage(db, researched.usage.map((usage) => ({ task: "research", model: researchTask.model, status: researched.ok && researched.brief.notes.length > 0 ? "succeeded" as const : "failed" as const, usage })), now);
  if (!researched.ok && researched.message === "The daily AI budget has been reached.") {
    return { ok: false, message: researched.message };
  }
  const notes = researched.ok ? researched.brief.notes : [];
  const task = resolveTask(env, settings, "fast");
  const titles = crawl.map((page) => page.title.trim()).filter((title) => title.length > 0).slice(0, 8).map((title) => title.slice(0, 80));
  const noteLine = notes.slice(0, 2).map((note) => note.quote).join(" | ").slice(0, 280);
  const result = await callModel({
    task: "fast",
    modelTask: "fast",
    system: "Reply with one JSON object {\"topics\": string[]} and no other text. Suggest exactly five short blog titles about the listed services or areas.",
    prompt: `Business: ${profile.businessName}. Services: ${profile.services.slice(0, 6).join("; ") || "none"}. Areas: ${profile.serviceAreas.slice(0, 6).join("; ") || "none"}. Customers: ${profile.targetCustomers.slice(0, 120) || "none"}. Avoid: ${profile.topicsToAvoid.slice(0, 4).join("; ") || "none"}. Existing titles: ${titles.join("; ") || "none"}. Notes: ${noteLine || "none"}.`,
    model: task.model,
    allowPaid: task.allowPaid,
    apiKey: env.aiApiKey,
    baseUrl: env.aiBaseUrl,
    timeoutMs: task.timeoutMs,
    maxTokens: Math.max(task.maxTokens, 800),
    budget: researched.usage.reduce(addKnownUsage, budget),
    accept: (value) => Array.isArray(value.topics) && value.topics.every((item) => typeof item === "string"),
  });
  for (const call of result.calls) {
    await insertUsage(db, call, now);
  }
  if (!result.ok) {
    return { ok: false, message: result.message };
  }
  const context = [profile.businessName, ...profile.services, ...profile.serviceAreas, ...profile.locations];
  const ideas = onTopic((result.value.topics as string[]).filter((item) => item.trim().length > 0), context, profile.topicsToAvoid);
  const filled = ideas.length >= 5 ? ideas : [...ideas, ...profileTopicIdeas(profile)];
  await insertAudit(db, { action: "content_generated", actor, targetId: profile.targetId, at: now, details: contentAudit({ task: "blog_topics", model: result.model, usage: result.calls.at(-1)?.usage ?? emptyUsage() }) });
  return { ok: true, topics: unusedTopics(filled, crawl.map((page) => ({ title: page.title, foldKey: page.foldKey }))) };
}

export async function queueDraft(db: Db, kind: "blog" | "page", pageType: PageType, topic: string, now: Date, options?: { autopost?: boolean }): Promise<{ ok: true; draft: PublicDraft } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, message: "Save the client profile first." };
  }
  if (topic.trim().length < 2) {
    return { ok: false, message: "Enter a topic." };
  }
  const draft: ContentDraft = { ...emptyDraft(kind, pageType, topic.trim(), profile.targetId, now.toISOString()), scheduled: options?.autopost === true };
  await drafts(db).insertOne(draft);
  await insertJob(db, kind === "blog" ? "blog" : "new_page", profile.targetId, options?.autopost === true ? { draftId: draft.draftId, autopost: true } : { draftId: draft.draftId }, now);
  return { ok: true, draft: publicDraft(draft, null) };
}

export async function runContentJob(db: Db, env: AppEnv, draftId: string, now: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const draft = await drafts(db).findOne({ draftId }, { projection: { _id: 0 } });
  const profile = await readProfile(db);
  if (draft === null || profile === null) {
    return { ok: false, error: "That draft was not found." };
  }
  await drafts(db).updateOne({ draftId }, { $set: { status: "researching", updatedAt: now.toISOString() } });
  const settings = await readSettings(db);
  let budget = await budgetFromUsage(db, now, settings?.tokenBudget ?? DEFAULT_TOKEN_BUDGET, settings?.costBudget ?? DEFAULT_COST_BUDGET);
  const researchTask = resolveTask(env, settings, "research");
  const researched = await researchBrief({
    topic: draft.topic,
    sourceUrls: [...profile.competitorUrls, ...profile.sourceUrls],
    provider: openAiResearch({ model: researchTask.model, apiKey: env.aiApiKey ?? "", baseUrl: env.aiBaseUrl, timeoutMs: researchTask.timeoutMs }),
    fetchPage: publicFetcher(env),
    budget,
    now,
  });
  await recordUsage(db, researched.usage.map((usage) => ({ task: "research", model: researchTask.model, status: researched.ok && researched.brief.notes.length > 0 ? "succeeded" as const : "failed" as const, usage })), now);
  if (!researched.ok) {
    await drafts(db).updateOne({ draftId }, { $set: { status: "failed", failure: researched.message, updatedAt: now.toISOString() } });
    await insertAudit(db, { action: "content_failed", actor: "worker", targetId: profile.targetId, at: now, details: { draftId, message: researched.message } });
    return { ok: false, error: researched.message };
  }
  budget = researched.usage.reduce(addKnownUsage, budget);
  await drafts(db).updateOne({ draftId }, { $set: { status: "drafting", sources: researched.brief.notes, questions: researched.brief.questions, updatedAt: now.toISOString() } });
  const crawl = await crawlRows(db, profile.targetId);
  const writer = resolveTask(env, settings, "writer");
  const instructions = draftInstructions(researched.brief, draft.kind);
  const pagePaths = crawl.slice(0, 12).map((page) => linkPath(page.url));
  const sourceUrls = researched.brief.notes.map((note) => note.url);
  const stored = await buildStoredContext(db, profile.targetId, draft.kind === "blog" ? "section writing" : "page ideas", 1200);
  const foundFacts = await factLine(db, profile.targetId);
  const result = await callModel({
    task: "writer",
    modelTask: "writer",
    system: instructions.system,
    prompt: `${stored.text}\n${instructions.prompt}\nBusiness: ${profile.businessName}. Services: ${profile.services.join("; ")}. Areas: ${profile.serviceAreas.join("; ")}. Customers: ${profile.targetCustomers}. Facts the article may use: ${profile.allowedFacts.join(" ")}. Tone: ${profile.toneOfVoice}. Do not mention: ${profile.topicsToAvoid.join("; ")}. Internal hrefs must be copied from this list and no other path: ${pagePaths.join(", ") || "none"}. External hrefs must be copied from this list and no other URL: ${sourceUrls.join(", ") || "none"}. Topic: ${draft.topic}.`,
    rejectMessage: draft.kind === "blog" ? "The draft is too short to publish. Write at least 600 words in four sections that explain the topic." : "The draft is too short to publish.",
    model: writer.model,
    allowPaid: writer.allowPaid,
    apiKey: env.aiApiKey,
    baseUrl: env.aiBaseUrl,
    timeoutMs: Math.max(writer.timeoutMs, DEFAULT_TIMEOUTS.writer, 90_000),
    maxTokens: Math.max(writer.maxTokens, DEFAULT_MAX_TOKENS.writer, 4_000),
    budget,
    accept: (value) => assembleDraft(value, context(draft.kind, profile, researched.brief.notes, crawl, foundFacts)).ok,
  });
  for (const call of result.calls) {
    await insertUsage(db, call, now);
  }
  if (!result.ok) {
    await drafts(db).updateOne({ draftId }, { $set: { status: "failed", failure: result.message, updatedAt: now.toISOString() } });
    await insertAudit(db, { action: "content_failed", actor: "worker", targetId: profile.targetId, at: now, details: contentAudit({ task: draft.kind, model: writer.model, usage: result.calls.at(-1)?.usage ?? emptyUsage() }) });
    return { ok: false, error: result.message };
  }
  const assembled = assembleDraft(result.value, context(draft.kind, profile, researched.brief.notes, crawl, foundFacts));
  if (!assembled.ok) {
    await drafts(db).updateOne({ draftId }, { $set: { status: "failed", failure: assembled.message, updatedAt: now.toISOString() } });
    return { ok: false, error: assembled.message };
  }
  const next: ContentDraft = {
    ...draft,
    ...assembled.shape,
    sources: researched.brief.notes,
    questions: researched.brief.questions,
    status: "ready",
    failure: null,
    version: 1,
    reviewed: draft.scheduled === true,
    updatedAt: now.toISOString(),
  };
  await drafts(db).replaceOne({ draftId }, next);
  await insertAudit(db, { action: "content_generated", actor: "worker", targetId: profile.targetId, at: now, details: contentAudit({ task: draft.kind, model: result.model, usage: result.calls.at(-1)?.usage ?? emptyUsage() }) });
  return { ok: true };
}

export async function editContent(db: Db, draftId: string, patch: { title?: string; description?: string; slug?: string; bodyHtml?: string; reviewed?: boolean; confirm?: string }, now: Date): Promise<{ ok: true; draft: PublicDraft } | { ok: false; message: string }> {
  const draft = await drafts(db).findOne({ draftId }, { projection: { _id: 0 } });
  if (draft === null || draft.status === "researching" || draft.status === "drafting") {
    return { ok: false, message: "That draft is not ready to edit." };
  }
  const slug = patch.slug === undefined ? undefined : slugFrom(patch.slug);
  if (patch.slug !== undefined && slug === null) {
    return { ok: false, message: "Use a short slug made of letters, numbers, and hyphens." };
  }
  const next = applyEdit(draft, { ...patch, slug: slug ?? undefined }, now.toISOString(), await editContext(db, draft, patch));
  await drafts(db).replaceOne({ draftId }, next);
  if (next.contentHash !== draft.contentHash && next.fixId !== null) {
    await fixes(db).updateOne({ fixId: next.fixId, state: { $in: ["draft", "approved"] } }, { $set: { state: "draft", approvedHash: null, updatedAt: now.toISOString() } });
  }
  const fix = next.fixId === null ? null : await fixes(db).findOne({ fixId: next.fixId }, { projection: { _id: 0, state: 1 } });
  return { ok: true, draft: publicDraft(next, fix) };
}

export async function publishContent(db: Db, env: AppEnv, actor: string, draftId: string, now: Date): Promise<{ ok: true; draft: PublicDraft; fixId: string } | { ok: false; message: string }> {
  const draft = await drafts(db).findOne({ draftId }, { projection: { _id: 0 } });
  const profile = await readProfile(db);
  if (draft === null || profile === null) {
    return { ok: false, message: "That draft was not found." };
  }
  const block = approvalBlock(draft.scheduled === true ? { ...draft, reviewed: true, claims: draft.claims.map((claim) => ({ ...claim, confirmed: true })) } : draft);
  if (block !== null) {
    return { ok: false, message: block };
  }
  const scan = await scans(db).findOne({ targetId: profile.targetId }, { projection: { _id: 0 } });
  const stale = scanReady(scan, now, scan?.headSha ?? "");
  if (stale !== null || scan === null) {
    return { ok: false, message: stale ?? "Run and confirm the repo scan first." };
  }
  const structure = siteStructure(scan.files, profile.contentRoot);
  const templatePath = draft.kind === "blog" ? structure.postTemplatePath ?? structure.pageTemplatePath : structure.pageTemplatePath;
  const path = contentPath(profile.contentRoot, draft.kind, draft.slug);
  if (templatePath === null || path === null) {
    return { ok: false, message: "The repo scan has no template for this page." };
  }
  if (draft.kind === "page") {
    const openPages = await fixes(db).countDocuments({ targetId: profile.targetId, ruleId: /^content\.page\./, state: { $in: ["draft", "approved", "pr_open"] } });
    const cap = pageCap(openPages + 1);
    if (cap !== null && draft.fixId === null) {
      return { ok: false, message: cap };
    }
  }
  const connected = await installationTransport(env, profile.installationId);
  if (!connected.ok) {
    return { ok: false, message: connected.message };
  }
  const read = createGithubRead(connected.transport);
  const template = await read.blobSha(profile.repoOwner, profile.repoName, templatePath, profile.defaultBranch);
  if (!template.ok) {
    return { ok: false, message: template.message };
  }
  const canonical = pageUrl(profile.siteUrl, path, profile.contentRoot);
  const filled = rewriteRelativeUrls(fillTemplate(template.text, {
    title: draft.title,
    description: draft.description,
    h1: draft.h1,
    bodyHtml: draft.bodyHtml,
    canonical,
    jsonLd: jsonLd({ title: draft.title, description: draft.description, canonical, businessName: profile.businessName, siteUrl: profile.siteUrl, faq: draft.faq }),
    imagePath: draft.imagePath,
    imageAlt: draft.imageAlt,
  }), templatePath, path);
  const files: FixFile[] = [fileChange(path, "", filled)];
  if (draft.kind === "blog" && structure.blogIndexPath !== null) {
    const index = await read.blobSha(profile.repoOwner, profile.repoName, structure.blogIndexPath, profile.defaultBranch);
    if (index.ok) {
      const listed = insertBlogEntry(index.text, indexHref(structure.blogIndexPath, path), draft.title, {
        summary: draft.description,
        meta: `${readingMinutes(draft.bodyHtml)} min read`,
        month: MONTHS[now.getUTCMonth()] ?? "",
        day: String(now.getUTCDate()),
      });
      if (listed !== index.text) {
        files.push(fileChange(structure.blogIndexPath, index.text, listed, index.sha));
      }
    }
  }
  if (structure.sitemapPath !== null) {
    const sitemap = await read.blobSha(profile.repoOwner, profile.repoName, structure.sitemapPath, profile.defaultBranch);
    if (sitemap.ok) {
      files.push(fileChange(structure.sitemapPath, sitemap.text, insertSitemapEntry(sitemap.text, canonical), sitemap.sha));
    }
  }
  const cap = overCap(files.length, files.reduce((sum, file) => sum + lineDiff(file.before, file.after).lines.length, 0), Math.max(...files.map((file) => Buffer.byteLength(file.after))));
  if (cap !== null) {
    return { ok: false, message: cap };
  }
  const ruleId = `content.${draft.kind}.${draft.draftId}`;
  const existing = draft.fixId === null ? null : await fixes(db).findOne({ fixId: draft.fixId }, { projection: { _id: 0 } });
  const job: FixJob = {
    fixId: existing?.fixId ?? randomUUID(),
    targetId: profile.targetId,
    ruleId,
    state: "draft",
    pages: [canonical],
    folds: [canonical],
    files,
    proposal: draft.title,
    approvedHash: null,
    branch: existing?.state === "pr_open" ? existing.branch : null,
    pullNumber: existing?.state === "pr_open" ? existing.pullNumber : null,
    pullUrl: existing?.state === "pr_open" ? existing.pullUrl : null,
    mergeSha: null,
    revertUrl: null,
    warnings: draft.linkWarning === null ? [] : [draft.linkWarning],
    failure: null,
    confirmation: null,
    syncedAt: null,
    createdAt: existing?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await fixes(db).updateOne({ fixId: job.fixId }, { $set: job }, { upsert: true });
  const next = { ...draft, fixId: job.fixId, updatedAt: now.toISOString() };
  await drafts(db).replaceOne({ draftId }, next);
  await insertAudit(db, { action: "content_approved", actor, targetId: profile.targetId, at: now, details: { draftId, fixId: job.fixId, hash: draft.contentHash } });
  return { ok: true, draft: publicDraft(next, { state: "draft" }), fixId: job.fixId };
}

function emptyDraft(kind: "blog" | "page", pageType: PageType, topic: string, targetId: string, now: string): ContentDraft {
  const base = { title: "", description: "", slug: slugFrom(topic) ?? "draft", bodyHtml: "", faq: [] as { question: string; answer: string }[] };
  return {
    draftId: randomUUID(),
    kind,
    pageType,
    version: 0,
    topic,
    status: "researching",
    h1: "",
    imagePath: null,
    imageAlt: null,
    sources: [],
    questions: [],
    claims: [],
    checks: [],
    similarity: null,
    placeBlock: null,
    linkWarning: null,
    reviewed: false,
    scheduled: false,
    contentHash: draftHash(base),
    fixId: null,
    failure: null,
    targetId,
    createdAt: now,
    updatedAt: now,
    ...base,
  };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function readingMinutes(html: string): number {
  const words = html.replace(/<[^>]+>/g, " ").trim().split(/\s+/).filter((word) => word.length > 0).length;
  return Math.max(1, Math.round(words / 200));
}

function fileChange(path: string, before: string, after: string, blobSha = ""): FixFile {
  return { path, blobSha, beforeHash: fileHash(before), afterHash: fileHash(after), before, after };
}

function context(kind: "blog" | "page", profile: { siteUrl: string; businessName: string; allowedFacts: string[]; disclaimers: string; callToAction: string; serviceAreas: string[] }, sources: ResearchNote[], crawl: { url: string; title: string; text: string; images?: string[] }[], found = "") {
  return {
    kind,
    siteUrl: profile.siteUrl,
    corpus: `${profile.businessName} ${profile.allowedFacts.join(" ")} ${found} ${crawl.map((page) => `${page.title} ${page.text}`).join(" ")}`,
    sources,
    crawl,
    places: profile.serviceAreas,
    disclaimers: profile.disclaimers,
    callToAction: profile.callToAction,
    knownImages: imagePaths(crawl),
  };
}

function imagePaths(crawl: { images?: string[] }[]): string[] {
  return [...new Set(crawl.flatMap((page) => page.images ?? []))];
}

async function editContext(db: Db, draft: ContentDraft, patch: { title?: string; description?: string; slug?: string; bodyHtml?: string }): Promise<CheckContext | undefined> {
  if (patch.title === undefined && patch.description === undefined && patch.slug === undefined && patch.bodyHtml === undefined) {
    return undefined;
  }
  const profile = await readProfile(db);
  if (profile === null) {
    return undefined;
  }
  const crawl = await crawlRows(db, profile.targetId);
  const found = await factLine(db, profile.targetId);
  return {
    kind: draft.kind,
    siteUrl: profile.siteUrl,
    corpus: `${profile.businessName} ${profile.allowedFacts.join(" ")} ${found} ${crawl.map((page) => `${page.title} ${page.text}`).join(" ")}`,
    crawl,
    places: profile.serviceAreas,
    disclaimers: profile.disclaimers,
  };
}

async function factLine(db: Db, targetId: string): Promise<string> {
  const run = await getRun(db, targetId);
  if (run === null) return "";
  const facts = await getFacts(db, run.runId, targetId);
  return facts.map((fact) => `${String(fact.kind)} ${String(fact.value)} on ${String(fact.sourceUrl ?? "")}`).join(" ");
}

async function recordUsage(db: Db, events: UsageEvent[], now: Date): Promise<void> {
  for (const event of events) {
    await insertUsage(db, event, now);
  }
}

function linkPath(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/$/, "") || "/";
  } catch {
    return url;
  }
}

async function crawlRows(db: Db, targetId: string): Promise<{ url: string; title: string; text: string; foldKey: string; images: string[] }[]> {
  const run = await getRun(db, targetId);
  if (run === null) {
    return [];
  }
  const pages = await db.collection<{ finalUrl: string; foldKey: string; extract?: { title: string | null; headings?: { text: string }[]; images?: { src: string }[] } }>("crawl_pages").find({ runId: run.runId }, { projection: { _id: 0, finalUrl: 1, foldKey: 1, extract: 1 } }).toArray();
  const stored = await db.collection<{ foldKey: string; text?: string; summary?: string }>("crawl_content").find({ runId: run.runId, targetId }, { projection: { _id: 0, foldKey: 1, text: 1, summary: 1 } }).toArray();
  const byKey = new Map(stored.map((row) => [row.foldKey, row]));
  return pages.map((page) => {
    const content = byKey.get(page.foldKey);
    const text = content?.text ?? content?.summary ?? page.extract?.headings?.map((heading) => heading.text).join(" ") ?? "";
    return {
      url: page.finalUrl,
      title: page.extract?.title ?? "",
      text,
      foldKey: page.foldKey,
      images: (page.extract?.images ?? []).map((image) => image.src).filter((src) => /^\/?[A-Za-z0-9._~/-]+$/.test(src) && !src.includes("..") && /\.(?:png|jpe?g|gif|webp|svg)$/i.test(src)),
    };
  });
}

export type PublicDraft = Omit<ContentDraft, "bodyHtml"> & { bodyHtml: string; chip: string };

function publicDraft(draft: ContentDraft, fix: { state: string } | null): PublicDraft {
  return { ...draft, chip: chipFor(draft.status, fix?.state ?? null) };
}

function emptyUsage() {
  return { promptTokens: null, completionTokens: null, cost: null, costState: "unknown" as const, tokenState: "unknown" as const };
}
