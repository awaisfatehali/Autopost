import { timingSafeEqual } from "node:crypto";

import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import { z } from "zod";

import { callModel } from "./ai/call-model";
import { DEFAULT_COST_BUDGET, DEFAULT_MODELS, DEFAULT_TOKEN_BUDGET } from "./ai/constants";
import { resolveTask } from "./ai/resolve";
import { checkCsrf } from "./auth/csrf";
import { logLoginStage, loginFailureMessage, SIGN_IN_SLOW, withStageTimeout } from "./auth/login-timing";
import { sessionPrecheck, type Access, type Role } from "./auth/gate";
import { loginWith } from "./auth/login";
import { clientKey, limitLogin } from "./auth/rate";
import { getDb } from "./db";
import { workerPass } from "./worker/pass";
import { loadEnv, type AppEnv } from "./env";
import { crawlLimitsOf, listRuns, publicRun, readRun, requestCancel, saveCrawlLimits, startCrawl } from "./crawl/job";
import { getFacts, getPageModel, getSiteRecord } from "./crawl/site-data";
import { explainReport } from "./crawl/explain";
import { blogList, blogQueue, blogTopics, contentEdit, contentPublish, pageList, pageQueue, pageSuggestions } from "./content/http";
import { socialCallback, socialChoose, socialDeliver, socialDisconnect, socialDraft, socialGet, socialImage, socialStart } from "./social/http";
import { errorMiddleware, normalizeErrors, requestContext } from "./feedback/http";
import { fixesApprove, fixesClose, fixesDraft, fixesGet, fixesMerge, fixesOpen, fixesRefresh, fixesUndo, githubTest, scanConfirm, scanGet, scanPost } from "./fix/http";
import { addressLine, clampLimits, pathOf, RULES, TOPIC_LABEL } from "../../seo/src/index";
import { enqueueAllowed, isJobType, publicJob } from "./jobs/model";
import { sniffImage } from "./profile/logo";
import { createProfileBody, profileFields, targetFields, validationFailure } from "./profile/schema";
import { applyProfileUpdate, changeTarget, createProfile } from "./profile/target";
import { defaultSettings, scheduleBlog, scheduleSocial, settingsBody, withAutopost } from "./settings/schema";
import {
  adminStore,
  bearerToken,
  budgetFromUsage,
  currentUser,
  insertAudit,
  insertJob,
  insertUsage,
  listAudit,
  listJobs,
  listUsage,
  monthUsage,
  readLogo,
  readProfile,
  readSettings,
  revokeSession,
  writeLogo,
  writeProfile,
  writeSettings,
} from "./store";

const loginBody = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(1).max(200),
}).strict();

const targetBody = targetFields.extend({ confirmHost: z.string().trim().min(1).max(200) }).strict();
const jobBody = z.object({ type: z.string() }).strict();

type Authed = { adminId: string; email: string; role: Role; sessionId: string };

export function createServer(env: AppEnv = loadEnv()): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.appOrigin, credentials: false }));
  app.use((req, res, next) => {
    if (req.path === "/api/profile/logo" && req.method === "POST") {
      express.raw({ type: "*/*", limit: "512kb" })(req, res, next);
      return;
    }
    express.json({ limit: "1mb" })(req, res, next);
  });
  app.use(requestContext);
  app.use(normalizeErrors);

  app.get("/health", (_req, res) => {
    res.status(200).json({ status: "ok" });
  });

  app.post("/api/auth/login", guard(env, "public"), async (req, res, next) => {
    try {
      const limited = limitLogin(clientKey(toRequest(req)));
      if (!limited.ok) {
        res.status(429).json({ error: { code: "RATE_LIMIT", message: "Too many sign-in attempts. Wait and try again." }, retryAfterMs: limited.retryAfterMs });
        return;
      }
      const parsed = loginBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Enter your email and password." } });
        return;
      }
      const dbStarted = Date.now();
      let db;
      try {
        db = await withStageTimeout(getDb(), 8_000);
      } catch (error) {
        logLoginStage(env.nodeEnv, "database", Date.now() - dbStarted);
        res.status(503).json({ error: { code: "UNAVAILABLE", message: loginFailureMessage(error) ?? SIGN_IN_SLOW } });
        return;
      }
      logLoginStage(env.nodeEnv, "database", Date.now() - dbStarted);
      const checkStarted = Date.now();
      const result = await loginWith(adminStore(db), {
        email: parsed.data.email,
        password: parsed.data.password,
        secret: env.sessionSecret,
        now: new Date(),
      });
      logLoginStage(env.nodeEnv, "password", Date.now() - checkStarted);
      if (!result.ok) {
        res.status(result.status).json({ error: { code: result.code, message: result.message } });
        return;
      }
      await insertAudit(db, { action: "login", actor: result.email, targetId: null, at: new Date(), details: {} });
      logLoginStage(env.nodeEnv, "session", Date.now() - dbStarted);
      res.status(200).json({ user: { email: result.email, role: result.role }, sessionToken: result.token });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/auth/logout", guard(env, "session"), async (req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const token = bearerToken(req.header("authorization"));
      if (token !== null) {
        await revokeSession(db, token, env.sessionSecret, new Date());
      }
      await insertAudit(db, { action: "logout", actor: user.email, targetId: null, at: new Date(), details: {} });
      res.status(200).json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/auth/me", guard(env, "session"), (req, res) => {
    const user = authed(res);
    res.status(200).json({ user: { email: user.email, role: user.role } });
    void req;
  });

  app.get("/api/profile", guard(env, "session"), async (_req, res, next) => {
    try {
      res.status(200).json({ profile: await readProfile(await getDb()) });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/profile", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const current = await readProfile(db);
      const now = new Date();
      if (current === null) {
        const parsed = createProfileBody.safeParse(req.body);
        if (!parsed.success) {
          const failure = validationFailure(parsed.error);
          res.status(400).json({ error: { code: "VALIDATION", message: "Check the highlighted fields.", details: failure.message, fieldErrors: failure.fieldErrors } });
          return;
        }
        const { siteUrl, repoOwner, repoName, defaultBranch, contentRoot, installationId, ...fields } = parsed.data;
        const profile = createProfile(fields, { siteUrl, repoOwner, repoName, defaultBranch, contentRoot, installationId }, now);
        await writeProfile(db, profile);
        await insertAudit(db, { action: "profile_created", actor: user.email, targetId: profile.targetId, at: now, details: { siteUrl: profile.siteUrl } });
        res.status(201).json({ profile });
        return;
      }
      const parsed = profileFields.safeParse(req.body);
      if (!parsed.success) {
        const failure = validationFailure(parsed.error);
        res.status(400).json({ error: { code: "VALIDATION", message: "Check the highlighted fields.", details: failure.message, fieldErrors: failure.fieldErrors } });
        return;
      }
      const profile = applyProfileUpdate(current, parsed.data, now);
      await writeProfile(db, profile);
      await insertAudit(db, { action: "profile_saved", actor: user.email, targetId: profile.targetId, at: now, details: {} });
      res.status(200).json({ profile });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/profile/logo", guard(env, "session"), async (_req, res, next) => {
    try {
      const logo = await readLogo(await getDb());
      if (logo === null) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "No logo has been uploaded." } });
        return;
      }
      res.status(200).setHeader("content-type", logo.contentType).setHeader("cache-control", "private, no-store").send(logo.bytes);
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/profile/logo", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile before uploading a logo." } });
        return;
      }
      const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
      const contentType = sniffImage(bytes);
      if (contentType === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Choose a PNG, JPEG, or WebP logo under 512 KB." } });
        return;
      }
      await writeLogo(db, contentType, Buffer.from(bytes));
      await insertAudit(db, { action: "logo_uploaded", actor: user.email, targetId: profile.targetId, at: new Date(), details: { contentType } });
      res.status(200).json({ hasLogo: true });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/profile/target", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const parsed = targetBody.safeParse(req.body);
      if (!parsed.success) {
        const failure = validationFailure(parsed.error);
        res.status(400).json({ error: { code: "VALIDATION", message: "Check the target fields.", details: failure.message, fieldErrors: failure.fieldErrors } });
        return;
      }
      const db = await getDb();
      const current = await readProfile(db);
      if (current === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile first." } });
        return;
      }
      const { confirmHost, ...target } = parsed.data;
      const changed = changeTarget(current, target, confirmHost, new Date());
      if (!changed.ok) {
        res.status(400).json({ error: { code: "VALIDATION", message: changed.message } });
        return;
      }
      await writeProfile(db, changed.profile);
      await insertAudit(db, {
        action: "target_changed",
        actor: user.email,
        targetId: changed.profile.targetId,
        at: new Date(),
        details: { previousTargetId: current.targetId, siteUrl: changed.profile.siteUrl },
      });
      res.status(200).json({ profile: changed.profile });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/settings", guard(env, "session"), async (_req, res, next) => {
    try {
      const db = await getDb();
      const saved = await readSettings(db);
      const settings = withAutopost(saved ?? defaultSettings({
        fast: env.models.fast ?? DEFAULT_MODELS.fast,
        writer: env.models.writer ?? DEFAULT_MODELS.writer,
        research: env.models.research ?? DEFAULT_MODELS.research,
      }, env.allowPaid));
      res.status(200).json({
        settings,
        resolved: {
          fast: resolveTask(env, settings, "fast"),
          writer: resolveTask(env, settings, "writer"),
          research: resolveTask(env, settings, "research"),
        },
      });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/settings", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const parsed = settingsBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Check the settings fields." } });
        return;
      }
      const db = await getDb();
      const now = new Date();
      const settings = scheduleSocial(scheduleBlog(parsed.data, now), now);
      await writeSettings(db, settings);
      await insertAudit(db, {
        action: "settings_saved",
        actor: user.email,
        targetId: null,
        at: new Date(),
        details: { allowPaid: parsed.data.allowPaid, scheduleEnabled: parsed.data.schedule.enabled, blogAutopost: settings.autopost.blog.enabled, socialAutopost: settings.autopost.social.enabled },
      });
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/settings/test-ai", guard(env, "write"), async (_req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const settings = await readSettings(db);
      const task = resolveTask(env, settings, "fast");
      const budget = await budgetFromUsage(db, new Date(), settings?.tokenBudget ?? DEFAULT_TOKEN_BUDGET, settings?.costBudget ?? DEFAULT_COST_BUDGET);
      const result = await callModel({
        task: "connection_test",
        modelTask: "fast",
        system: "Reply with one JSON object and nothing else.",
        prompt: "Return a JSON object with ok set to true.",
        model: task.model,
        allowPaid: task.allowPaid,
        apiKey: env.aiApiKey,
        baseUrl: env.aiBaseUrl,
        timeoutMs: Math.max(task.timeoutMs, 90_000),
        maxTokens: Math.min(task.maxTokens, 200),
        budget,
        accept: (value) => value.ok === true,
      });
      const now = new Date();
      for (const call of result.calls) {
        await insertUsage(db, call, now);
      }
      await insertAudit(db, {
        action: "ai_test",
        actor: user.email,
        targetId: null,
        at: now,
        details: { ok: result.ok, code: result.ok ? "ok" : result.code, model: task.model },
      });
      if (!result.ok) {
        res.status(result.code === "budget" ? 429 : 502).json({ error: { code: result.code, message: result.message } });
        return;
      }
      res.status(200).json({ ok: true, model: result.model });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawls", guard(env, "session"), async (_req, res, next) => {
    try {
      const profile = await readProfile(await getDb());
      if (profile === null) {
        res.status(200).json({ runs: [], active: null });
        return;
      }
      const db = await getDb();
      const rows = await listRuns(db, profile.targetId);
      const active = rows.find((run) => run.status === "queued" || run.status === "running") ?? null;
      res.status(200).json({ runs: rows.map(publicRun), active, limits: await crawlLimitsOf(db), ignoreRobots: profile.ignoreRobots === true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawls/current", guard(env, "session"), async (req, res, next) => {
    try {
      const runId = typeof req.query.runId === "string" ? req.query.runId : "";
      const db = await getDb();
      const profile = await readProfile(db);
      const listed = profile === null ? [] : await listRuns(db, profile.targetId);
      const chosen = runId.length > 0 ? runId : listed[0]?.runId ?? "";
      if (chosen.length === 0) {
        res.status(200).json({ run: null, pages: [], findings: [], rules: rulePayload(), addressLine: null });
        return;
      }
      const detail = await readRun(db, chosen);
      if (detail === null || profile === null || detail.run.targetId !== profile.targetId) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "That crawl was not found." } });
        return;
      }
      res.status(200).json({
        run: publicRun(detail.run),
        pages: detail.pages.map(publicPage),
        findings: detail.findings,
        rules: rulePayload(),
        topics: TOPIC_LABEL,
        addressLine: addressLine(detail.run.counts.addresses, detail.run.counts.pages),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/crawls", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile before crawling." } });
        return;
      }
      const started = await startCrawl(db, profile, user.email, new Date());
      if (!started.ok) {
        res.status(409).json({ error: { code: "BUSY", message: started.message } });
        return;
      }
      res.status(201).json({ run: publicRun(started.run) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/crawls/cancel", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const runId = typeof req.body?.runId === "string" ? req.body.runId : "";
      const cancelled = await requestCancel(await getDb(), runId, user.email, new Date());
      if (!cancelled) {
        res.status(400).json({ error: { code: "VALIDATION", message: "That crawl is not running." } });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawls/export", guard(env, "session"), async (req, res, next) => {
    try {
      const runId = typeof req.query.runId === "string" ? req.query.runId : "";
      const kind = typeof req.query.kind === "string" ? req.query.kind : "json";
      const db = await getDb();
      const profile = await readProfile(db);
      const detail = await readRun(db, runId);
      if (detail === null || profile === null || detail.run.targetId !== profile.targetId) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "That crawl was not found." } });
        return;
      }
      if (kind === "findings") {
        res.status(200).type("text/csv").send(toCsv(["rule", "severity", "path", "evidence"], detail.findings.map((finding) => [finding.ruleId, finding.severity, finding.paths.join(" "), finding.evidence])));
        return;
      }
      if (kind === "pages") {
        res.status(200).type("text/csv").send(toCsv(["path", "status", "title", "fold"], detail.pages.map((page) => [pagePath(page.finalUrl), String(page.status ?? ""), page.extract.title ?? "", page.foldKey])));
        return;
      }
      const site = await getSiteRecord(db, detail.run.runId, detail.run.targetId);
      res.status(200).json({
        schema: "crawl-export-2",
        schemaVersion: detail.run.schemaVersion ?? 1,
        run: publicRun(detail.run),
        pages: detail.pages.map(publicPage),
        findings: detail.findings,
        site,
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawls/page", guard(env, "session"), async (req, res, next) => {
    try {
      const runId = typeof req.query.runId === "string" ? req.query.runId : "";
      const foldKey = typeof req.query.foldKey === "string" ? req.query.foldKey : "";
      const db = await getDb();
      const profile = await readProfile(db);
      const detail = await readRun(db, runId);
      if (detail === null || profile === null || detail.run.targetId !== profile.targetId) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "That crawl was not found." } });
        return;
      }
      const model = await getPageModel(db, profile.targetId, foldKey);
      res.status(200).json({ model });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/crawls/site", guard(env, "session"), async (req, res, next) => {
    try {
      const runId = typeof req.query.runId === "string" ? req.query.runId : "";
      const db = await getDb();
      const profile = await readProfile(db);
      const detail = await readRun(db, runId);
      if (detail === null || profile === null || detail.run.targetId !== profile.targetId) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "That crawl was not found." } });
        return;
      }
      res.status(200).json({ site: await getSiteRecord(db, runId, profile.targetId) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/crawls/explain", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile first." } });
        return;
      }
      const explained = await explainReport(db, env, profile.targetId, user.email, new Date());
      if (!explained.ok) {
        res.status(400).json({ error: { code: "VALIDATION", message: explained.message } });
        return;
      }
      res.status(200).json({ summary: explained.summary });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/profile/suggestions", guard(env, "session"), async (_req, res, next) => {
    try {
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(200).json({ suggestions: [] });
        return;
      }
      const run = await db.collection<{ runId: string }>("crawl_runs").find({ targetId: profile.targetId, status: "completed" }).sort({ finishedAt: -1 }).limit(1).next();
      const facts = run === null ? [] : await getFacts(db, run.runId, profile.targetId);
      res.status(200).json({ suggestions: facts.map((fact) => ({ ...fact, label: "Found on a page. This is not a verified fact." })) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/profile/suggestions/accept", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const kind = typeof req.body?.kind === "string" ? req.body.kind : "";
      const value = typeof req.body?.value === "string" ? req.body.value.trim().slice(0, 300) : "";
      const sourceUrl = typeof req.body?.sourceUrl === "string" ? req.body.sourceUrl.slice(0, 300) : "";
      if (value.length === 0 || !["phone", "email", "address", "hours", "social", "businessName"].includes(kind)) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Choose a suggestion to accept." } });
        return;
      }
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile first." } });
        return;
      }
      if (kind === "social" && !/^https?:\/\//i.test(value)) {
        res.status(400).json({ error: { code: "VALIDATION", message: "That social link is not a web address." } });
        return;
      }
      if (kind === "social") {
        const platform = platformOf(value);
        if (!profile.socialHandles.some((item) => item.profileUrl === value) && profile.socialHandles.length < 10) {
          profile.socialHandles.push({ platform, handle: value.split("/").filter((part: string) => part.length > 0).at(-1) ?? value, profileUrl: value });
        }
      } else if (!profile.allowedFacts.includes(value) && profile.allowedFacts.length < 40) {
        profile.allowedFacts.push(value);
      }
      await writeProfile(db, profile);
      await insertAudit(db, { action: "profile_suggestion_accepted", actor: user.email, targetId: profile.targetId, at: new Date(), details: { kind, value, sourceUrl } });
      res.status(200).json({ profile });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/profile/robots", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const ignore = req.body?.ignoreRobots === true;
      const confirmed = req.body?.confirm === true;
      if (ignore && !confirmed) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Confirm that you manage this site before ignoring robots.txt." } });
        return;
      }
      const db = await getDb();
      const profile = await readProfile(db);
      if (profile === null) {
        res.status(400).json({ error: { code: "VALIDATION", message: "Save the client profile first." } });
        return;
      }
      profile.ignoreRobots = ignore;
      await writeProfile(db, profile);
      await insertAudit(db, { action: ignore ? "robots_override_on" : "robots_override_off", actor: user.email, targetId: profile.targetId, at: new Date(), details: { ignoreRobots: ignore } });
      res.status(200).json({ ignoreRobots: ignore });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/settings/crawl", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const limits = clampLimits(req.body);
      const db = await getDb();
      await saveCrawlLimits(db, limits);
      await insertAudit(db, { action: "crawl_settings_saved", actor: user.email, targetId: null, at: new Date(), details: { pageCap: limits.pageCap } });
      res.status(200).json({ limits });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/scan", guard(env, "session"), (req, res, next) => {
    void scanGet(req, res, next);
  });
  app.post("/api/scan", guard(env, "write"), (req, res, next) => {
    void scanPost(req, res, next);
  });
  app.post("/api/scan/confirm", guard(env, "write"), (req, res, next) => {
    void scanConfirm(req, res, next);
  });
  app.get("/api/fixes", guard(env, "session"), (req, res, next) => {
    void fixesGet(req, res, next);
  });
  app.post("/api/fixes/draft", guard(env, "write"), (req, res, next) => {
    void fixesDraft(req, res, next);
  });
  app.post("/api/fixes/approve", guard(env, "write"), (req, res, next) => {
    void fixesApprove(req, res, next);
  });
  app.post("/api/fixes/open", guard(env, "write"), (req, res, next) => {
    void fixesOpen(req, res, next);
  });
  app.post("/api/fixes/merge", guard(env, "write"), (req, res, next) => {
    void fixesMerge(req, res, next);
  });
  app.post("/api/fixes/close", guard(env, "write"), (req, res, next) => {
    void fixesClose(req, res, next);
  });
  app.post("/api/fixes/undo", guard(env, "write"), (req, res, next) => {
    void fixesUndo(req, res, next);
  });
  app.post("/api/fixes/refresh", guard(env, "write"), (req, res, next) => {
    void fixesRefresh(req, res, next);
  });
  app.post("/api/settings/test-github", guard(env, "write"), (req, res, next) => {
    void githubTest(req, res, next);
  });
  app.get("/api/blog", guard(env, "session"), (req, res, next) => {
    void blogList(req, res, next);
  });
  app.post("/api/blog/topics", guard(env, "write"), (req, res, next) => {
    void blogTopics(req, res, next);
  });
  app.post("/api/blog/drafts", guard(env, "write"), (req, res, next) => {
    void blogQueue(req, res, next);
  });
  app.put("/api/blog/drafts", guard(env, "write"), (req, res, next) => {
    void contentEdit(req, res, next);
  });
  app.post("/api/blog/publish", guard(env, "write"), (req, res, next) => {
    void contentPublish(req, res, next);
  });
  app.get("/api/pages", guard(env, "session"), (req, res, next) => {
    void pageList(req, res, next);
  });
  app.get("/api/pages/suggestions", guard(env, "session"), (req, res, next) => {
    void pageSuggestions(req, res, next);
  });
  app.post("/api/pages/drafts", guard(env, "write"), (req, res, next) => {
    void pageQueue(req, res, next);
  });
  app.put("/api/pages/drafts", guard(env, "write"), (req, res, next) => {
    void contentEdit(req, res, next);
  });
  app.post("/api/pages/publish", guard(env, "write"), (req, res, next) => {
    void contentPublish(req, res, next);
  });
  app.get("/api/social", guard(env, "session"), (req, res, next) => {
    void socialGet(req, res, next);
  });
  app.get("/api/social/facebook/start", guard(env, "session"), (req, res, next) => {
    void socialStart("facebook", req, res, next);
  });
  app.get("/api/social/facebook/callback", guard(env, "session"), (req, res, next) => {
    void socialCallback(req, res, next);
  });
  app.get("/api/social/instagram/start", guard(env, "session"), (req, res, next) => {
    void socialStart("instagram", req, res, next);
  });
  app.get("/api/social/instagram/callback", guard(env, "session"), (req, res, next) => {
    void socialCallback(req, res, next);
  });
  app.post("/api/social/account/choose", guard(env, "write"), (req, res, next) => {
    void socialChoose(req, res, next);
  });
  app.post("/api/social/account/disconnect", guard(env, "write"), (req, res, next) => {
    void socialDisconnect(req, res, next);
  });
  app.post("/api/social/posts", guard(env, "write"), (req, res, next) => {
    void socialDraft(req, res, next);
  });
  app.post("/api/social/posts/publish", guard(env, "write"), (req, res, next) => {
    void socialDeliver(req, res, next);
  });
  app.post("/api/autopost/due", guard(env, "write"), async (_req, res, next) => {
    try {
      const jobId = await workerPass(await getDb(), "scheduler", new Date());
      res.status(200).json({ ok: true, jobId });
    } catch (error) {
      next(error);
    }
  });
  app.get("/api/social/media/:imageId", guard(env, "public"), (req, res, next) => {
    void socialImage(req, res, next);
  });
  app.get("/api/jobs", guard(env, "session"), async (_req, res, next) => {
    try {
      const rows = await listJobs(await getDb());
      res.status(200).json({ jobs: rows.map(publicJob) });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/jobs", guard(env, "write"), async (req, res, next) => {
    try {
      const user = authed(res);
      const parsed = jobBody.safeParse(req.body);
      const type = parsed.success ? parsed.data.type : "";
      if (!isJobType(type) || !enqueueAllowed(type)) {
        res.status(400).json({ error: { code: "VALIDATION", message: "That job is not available yet." } });
        return;
      }
      const db = await getDb();
      const profile = await readProfile(db);
      const job = await insertJob(db, type, profile?.targetId ?? "none", {}, new Date());
      await insertAudit(db, { action: "job_enqueued", actor: user.email, targetId: job.targetId, at: new Date(), details: { type: job.type, jobId: job.jobId } });
      res.status(201).json({ job: publicJob(job) });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/logs/audit", guard(env, "session"), async (req, res, next) => {
    try {
      const action = typeof req.query.action === "string" ? req.query.action.trim() : "";
      const from = dateParam(req.query.from);
      const to = dateParam(req.query.to);
      const rows = await listAudit(await getDb(), {
        ...(action.length > 0 ? { action } : {}),
        ...(from === null ? {} : { from }),
        ...(to === null ? {} : { to }),
      });
      res.status(200).json({
        rows: rows.map((row) => ({
          action: row.action,
          actor: row.actor,
          targetId: row.targetId,
          at: row.at instanceof Date ? row.at.toISOString() : String(row.at),
          details: row.details,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/logs/usage", guard(env, "session"), async (req, res, next) => {
    try {
      const task = typeof req.query.task === "string" ? req.query.task.trim() : "";
      const from = dateParam(req.query.from);
      const to = dateParam(req.query.to);
      const db = await getDb();
      const now = new Date();
      const [rows, month] = await Promise.all([
        listUsage(db, {
          ...(task.length > 0 ? { task } : {}),
          ...(from === null ? {} : { from }),
          ...(to === null ? {} : { to }),
        }),
        monthUsage(db, now),
      ]);
      res.status(200).json({
        month,
        rows: rows.map((row) => ({
          task: row.task,
          model: row.model,
          status: row.status,
          promptTokens: row.promptTokens,
          completionTokens: row.completionTokens,
          cost: row.cost,
          costState: row.costState,
          tokenState: row.tokenState,
          at: row.at instanceof Date ? row.at.toISOString() : String(row.at),
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.use(errorMiddleware);

  return app;
}

function rulePayload() {
  return RULES.map((rule) => ({ id: rule.id, topic: rule.topic, severity: rule.severity, title: rule.title, why: rule.why, how: rule.how, fixability: rule.fixability }));
}

function publicPage(page: { finalUrl: string; requestedUrl: string; foldKey: string; status: number | null; contentType: string; html: boolean; fileKind: "page" | "file"; title?: string; via: "sitemap" | "link" | "both"; depth: number; loadTimeMs: number; redirectChain: string[]; extract: { title: string | null; description: string | null; canonical: string | null; robots: string | null; images: { alt: string | null; src: string; bytes: number | null }[] } }) {
  const aliases = page.requestedUrl === page.finalUrl ? [] : [pathOf(page.requestedUrl)];
  return {
    path: pathOf(page.finalUrl),
    requestedPath: pathOf(page.requestedUrl),
    finalUrl: page.finalUrl,
    foldKey: page.foldKey,
    status: page.status,
    html: page.html,
    fileKind: page.fileKind,
    via: page.via,
    depth: page.depth,
    loadTimeMs: page.loadTimeMs,
    redirectChain: page.redirectChain.map(pathOf),
    title: page.extract.title,
    description: page.extract.description,
    canonical: page.extract.canonical,
    robots: page.extract.robots,
    images: page.extract.images.map((image) => ({ alt: image.alt, path: pathOf(image.src), bytes: image.bytes })),
    aliases,
  };
}

function pagePath(url: string): string {
  return pathOf(url);
}

function toCsv(headers: string[], rows: string[][]): string {
  const cell = (value: string) => `"${value.replaceAll("\"", "\"\"")}"`;
  return [headers.map(cell).join(","), ...rows.map((row) => row.map(cell).join(","))].join("\n");
}

function guard(env: AppEnv, access: Access) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const provided = req.header("x-bff-secret") ?? "";
      if (!sameSecret(provided, env.bffSecret)) {
        res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Request was rejected." } });
        return;
      }
      const user = await currentUser(bearerToken(req.header("authorization")), env, await getDb());
      const result = sessionPrecheck({
        method: req.method,
        access,
        role: user?.role ?? null,
        csrfOk: checkCsrf(toRequest(req), env.appOrigin),
      });
      if (!result.ok || (access !== "public" && user === null)) {
        const status = result.ok ? 401 : result.status;
        const code = result.ok ? "UNAUTHENTICATED" : result.code;
        res.status(status).json({ error: { code, message: status === 401 ? "Sign in to continue." : "Request was rejected." } });
        return;
      }
      if (user !== null) {
        res.locals.user = user;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

function platformOf(url: string): "facebook" | "instagram" | "linkedin" | "youtube" | "x" | "tiktok" | "other" {
  const host = url.toLowerCase();
  if (host.includes("instagram")) return "instagram";
  if (host.includes("linkedin")) return "linkedin";
  if (host.includes("youtube")) return "youtube";
  if (host.includes("tiktok")) return "tiktok";
  if (host.includes("twitter") || host.includes("://x.com") || host.includes("://www.x.com")) return "x";
  if (host.includes("facebook")) return "facebook";
  return "other";
}

function authed(res: Response): Authed {
  return res.locals.user as Authed;
}

function toRequest(req: Request): globalThis.Request {
  return new globalThis.Request(`http://127.0.0.1${req.originalUrl}`, {
    method: req.method,
    headers: {
      origin: req.header("origin") ?? "",
      "x-requested-with": req.header("x-requested-with") ?? "",
      "x-forwarded-for": req.header("x-forwarded-for") ?? req.ip ?? "",
    },
  });
}

function sameSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function dateParam(value: unknown): Date | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
