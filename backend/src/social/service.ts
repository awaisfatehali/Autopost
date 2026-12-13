import { randomBytes, randomUUID } from "node:crypto";

import { Binary, type Db } from "mongodb";

import { callModel } from "../ai/call-model";
import { DEFAULT_COST_BUDGET, DEFAULT_TOKEN_BUDGET } from "../ai/constants";
import { resolveTask } from "../ai/resolve";
import { publicFetcher } from "../content/fetch-page";
import { openAiResearch } from "../content/openrouter-search";
import { researchBrief } from "../content/research";
import type { AppEnv } from "../env";
import { addKnownUsage } from "../ai/usage";
import { budgetFromUsage, insertAudit, insertUsage, readLogo, readProfile, readSettings, writeSocialStarts } from "../store";
import { defaultAutopost, withAutopost } from "../settings/schema";
import type { ClientProfile } from "../profile/target";
import { captionOk, cleanCaption, headlineFrom, publishAllowed, withSiteLink } from "./caption";
import { dueSlotKeys, nextSocialDate, sameLocalDate, zonedInstant } from "./clock";
import { openSeal, seal } from "./crypto";
import { brandJpeg, generateJpeg } from "./image";
import { outcomeMessage } from "./messages";
import { exchangePages, FACEBOOK_SCOPES, INSTAGRAM_SCOPES, loginUrl, publishFacebook, publishInstagram, redirectUri, type PageChoice } from "./meta";

export type SocialNetwork = "facebook" | "instagram";
export type SocialStatus = "ready" | "scheduled" | "publishing" | "posted" | "failed";

type AccountDoc = {
  accountId: string;
  targetId: string;
  pageId: string;
  pageName: string;
  igUserId: string | null;
  igUsername: string | null;
  tokenSeal: string;
  igTokenSeal: string | null;
  status: "connected" | "needs_reconnect" | "off";
  igStatus: "connected" | "needs_reconnect" | null;
  updatedAt: string;
};

type PendingPage = { pageId: string; pageName: string; igUserId: string | null; igUsername: string | null; tokenSeal: string };

type PendingDoc = {
  state: string;
  targetId: string;
  adminId: string;
  network: "facebook" | "instagram";
  expiresAt: Date;
  pages: PendingPage[];
};

type PostDoc = {
  postId: string;
  targetId: string;
  accountId: string;
  networks: SocialNetwork[];
  source: "autopost" | "custom";
  slot: string | null;
  topic: string;
  caption: string;
  imageId: string | null;
  status: SocialStatus;
  scheduledFor: string | null;
  failure: string | null;
  facebookId: string | null;
  instagramId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type PublicPost = {
  postId: string;
  networks: SocialNetwork[];
  source: "autopost" | "custom";
  topic: string;
  caption: string;
  imageId: string | null;
  status: SocialStatus;
  scheduledFor: string | null;
  slot: string | null;
  failure: string | null;
  createdAt: string;
};

const accounts = (db: Db) => db.collection<AccountDoc>("social_accounts");
const pending = (db: Db) => db.collection<PendingDoc>("social_oauth");
const posts = (db: Db) => db.collection<PostDoc>("social_posts");
const images = (db: Db) => db.collection<{ imageId: string; bytes: Binary }>("social_images");

export async function ensureSocialIndexes(db: Db): Promise<void> {
  await accounts(db).createIndex({ targetId: 1 }, { unique: true });
  await pending(db).createIndex({ state: 1 }, { unique: true });
  await pending(db).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await posts(db).createIndex({ postId: 1 }, { unique: true });
  await posts(db).createIndex({ slot: 1 }, { unique: true, partialFilterExpression: { slot: { $type: "string" } } });
  await posts(db).createIndex({ status: 1, scheduledFor: 1 });
  await images(db).createIndex({ imageId: 1 }, { unique: true });
}

export function hostIsPublic(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1";
  } catch {
    return false;
  }
}

export async function socialHome(db: Db): Promise<{
  account: { pageId: string; pageName: string; igUserId: string | null; igUsername: string | null; status: AccountDoc["status"]; igStatus: AccountDoc["igStatus"] } | null;
  choices: { pageId: string; pageName: string; igUsername: string | null }[];
  posts: PublicPost[];
  timezone: string;
}> {
  const zone = await clockOf(db);
  const profile = await readProfile(db);
  if (profile === null) {
    return { account: null, choices: [], posts: [], timezone: zone.timezone };
  }
  const account = await accounts(db).findOne({ targetId: profile.targetId }, { projection: { _id: 0, tokenSeal: 0, igTokenSeal: 0 } });
  const open = await pending(db).find({ targetId: profile.targetId, expiresAt: { $gt: new Date() } }).sort({ expiresAt: -1 }).limit(1).next();
  const rows = await posts(db).find({ targetId: profile.targetId }, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(30).toArray();
  return {
    account: account === null ? null : { pageId: account.pageId, pageName: account.pageName, igUserId: account.igStatus === "connected" || account.igStatus === "needs_reconnect" ? account.igUserId : null, igUsername: account.igUsername, status: account.status === "needs_reconnect" ? "needs_reconnect" : account.status === "connected" ? "connected" : "off", igStatus: account.igStatus === "connected" || account.igStatus === "needs_reconnect" ? account.igStatus : null },
    choices: (open?.pages ?? []).map((page) => ({ pageId: page.pageId, pageName: page.pageName, igUsername: page.igUsername })),
    posts: rows.map(publicPost),
    timezone: zone.timezone,
  };
}

export async function startConnect(db: Db, env: AppEnv, adminId: string, network: "facebook" | "instagram", now: Date): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, message: "Save the client profile first." };
  }
  const app = appCredentials(env);
  if (app === null) {
    return { ok: false, message: "The Facebook app is not set up on the server yet." };
  }
  const state = randomBytes(24).toString("hex");
  await pending(db).insertOne({ state, targetId: profile.targetId, adminId, network, expiresAt: new Date(now.getTime() + 10 * 60 * 1000), pages: [] });
  const scopes = network === "instagram" ? INSTAGRAM_SCOPES : FACEBOOK_SCOPES;
  return { ok: true, url: loginUrl(app.id, redirectUri(env.appOrigin), state, scopes) };
}

export async function finishConnect(db: Db, env: AppEnv, adminId: string, query: { code?: string; state?: string; error?: string }, now: Date): Promise<string> {
  if (query.error === "access_denied") {
    return "/profile?error=denied#social";
  }
  const state = query.state ?? "";
  const code = query.code ?? "";
  const row = state.length > 0 ? await pending(db).findOne({ state }) : null;
  const network = row?.network === "instagram" ? "instagram" : "facebook";
  const app = appCredentials(env);
  if (row === null || row.adminId !== adminId || row.expiresAt.getTime() < now.getTime() || app === null || code.length === 0) {
    return "/profile?error=connect#social";
  }
  const exchanged = await exchangePages({ appId: app.id, appSecret: app.secret, redirectUri: redirectUri(env.appOrigin), code });
  if (!exchanged.ok) {
    await pending(db).deleteOne({ state });
    return "/profile?error=connect#social";
  }
  const pages = network === "instagram" ? exchanged.pages.filter((page) => page.igUserId !== null) : exchanged.pages;
  if (pages.length === 0) {
    await pending(db).deleteOne({ state });
    return network === "instagram" ? "/profile?error=instagram#social" : "/profile?error=connect#social";
  }
  if (pages.length === 1) {
    const only = pages[0];
    if (only === undefined) {
      return "/profile?error=connect#social";
    }
    await saveAccount(db, env, row.targetId, only, network, now);
    await pending(db).deleteOne({ state });
    await insertAudit(db, { action: "social_connected", actor: adminId, targetId: row.targetId, at: now, details: { pageId: only.pageId, network } });
    return network === "instagram" ? "/profile?connected=instagram#social" : "/profile?connected=1#social";
  }
  await pending(db).updateOne({ state }, { $set: { pages: pages.map((page) => ({ pageId: page.pageId, pageName: page.pageName, igUserId: page.igUserId, igUsername: page.igUsername, tokenSeal: seal(env.sessionSecret, page.pageToken) })), expiresAt: new Date(now.getTime() + 10 * 60 * 1000) } });
  return "/profile?choose=1#social";
}

export async function choosePage(db: Db, env: AppEnv, adminId: string, pageId: string, now: Date): Promise<{ ok: true } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, message: "Save the client profile first." };
  }
  const row = await pending(db).find({ targetId: profile.targetId, adminId, expiresAt: { $gt: now } }).sort({ expiresAt: -1 }).limit(1).next();
  const page = row?.pages.find((item) => item.pageId === pageId);
  if (row === null || page === undefined) {
    return { ok: false, message: "Choose the Page again. That connection expired." };
  }
  const token = openSeal(env.sessionSecret, page.tokenSeal);
  if (token === null) {
    return { ok: false, message: "Choose the Page again. That connection expired." };
  }
  const network = row.network === "instagram" ? "instagram" : "facebook";
  await saveAccount(db, env, profile.targetId, { ...page, pageToken: token }, network, now);
  await pending(db).deleteOne({ state: row.state });
  await insertAudit(db, { action: "social_connected", actor: adminId, targetId: profile.targetId, at: now, details: { pageId } });
  return { ok: true };
}

export async function disconnectAccount(db: Db, actor: string, network: "facebook" | "instagram", now: Date): Promise<{ ok: true } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  if (profile === null) {
    return { ok: false, message: "Save the client profile first." };
  }
  const account = await accounts(db).findOne({ targetId: profile.targetId });
  if (account === null) {
    return { ok: true };
  }
  const facebookLeft = network === "facebook" ? false : account.status === "connected" || account.status === "needs_reconnect";
  const instagramLeft = network === "instagram" ? false : account.igStatus === "connected" || account.igStatus === "needs_reconnect";
  if (!facebookLeft && !instagramLeft) {
    await accounts(db).deleteOne({ targetId: profile.targetId });
  } else if (network === "instagram") {
    await accounts(db).updateOne({ targetId: profile.targetId }, { $set: { igUserId: null, igUsername: null, igTokenSeal: null, igStatus: null, updatedAt: now.toISOString() } });
  } else {
    await accounts(db).updateOne({ targetId: profile.targetId }, { $set: { pageId: "", pageName: "", tokenSeal: "", status: "off", updatedAt: now.toISOString() } });
  }
  await pending(db).deleteMany({ targetId: profile.targetId, network });
  await posts(db).updateMany({ targetId: profile.targetId, networks: network, status: { $in: ["ready", "scheduled", "publishing"] } }, { $set: { status: "failed", failure: network === "instagram" ? "Instagram was disconnected." : "The Page was disconnected.", updatedAt: now.toISOString() } });
  await insertAudit(db, { action: "social_disconnected", actor, targetId: profile.targetId, at: now, details: { network } });
  return { ok: true };
}

export async function createCustom(db: Db, env: AppEnv, actor: string, topic: string, networks: SocialNetwork[], now: Date): Promise<{ ok: true; post: PublicPost } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  const account = profile === null ? null : await accounts(db).findOne({ targetId: profile.targetId });
  if (profile === null || account === null) {
    return { ok: false, message: "Connect a Facebook Page or Instagram from the Profile first." };
  }
  if (networks.includes("facebook") && account.status !== "connected") {
    return { ok: false, message: account.status === "needs_reconnect" ? "The Facebook connection expired. Connect the Page again." : "Connect a Facebook Page first." };
  }
  if (networks.includes("instagram") && account.igStatus !== "connected") {
    return { ok: false, message: account.igStatus === "needs_reconnect" ? "The Instagram connection expired. Connect Instagram again." : "Connect Instagram from the Profile first." };
  }
  const made = await compose(db, env, profile, topic.trim().length >= 2 ? topic.trim() : profile.businessName, now);
  if (!made.ok) {
    return made;
  }
  await posts(db).updateMany({ targetId: profile.targetId, source: "custom", status: "ready" }, { $set: { status: "failed", failure: "A newer post replaced this draft.", updatedAt: now.toISOString() } });
  const post = emptyPost(profile.targetId, account.accountId, networks, "custom", null, made.topic, now);
  post.caption = made.caption;
  post.imageId = made.imageId;
  post.status = "ready";
  await posts(db).insertOne(post);
  await insertAudit(db, { action: "social_drafted", actor, targetId: profile.targetId, at: now, details: { postId: post.postId } });
  return { ok: true, post: publicPost(post) };
}

export async function deliverCustom(db: Db, env: AppEnv, postId: string, when: "now" | "later", at: string | null, now: Date): Promise<{ ok: true; post: PublicPost } | { ok: false; message: string }> {
  const profile = await readProfile(db);
  const current = profile === null ? null : await posts(db).findOne({ postId, targetId: profile.targetId, source: "custom", status: "ready" }, { projection: { _id: 0 } });
  if (current === null) {
    return { ok: false, message: "That post is no longer waiting." };
  }
  if (when === "later") {
    const settings = await clockOf(db);
    const instant = at === null ? null : zonedInstant(at.slice(0, 10), at.slice(11, 16), settings.timezone);
    if (instant === null || instant.getTime() < now.getTime() + 60_000) {
      return { ok: false, message: "Choose a time that has not passed." };
    }
    const saved = await posts(db).findOneAndUpdate({ postId, status: "ready" }, { $set: { status: "scheduled", scheduledFor: instant.toISOString(), updatedAt: now.toISOString() } }, { returnDocument: "after", projection: { _id: 0 } });
    return saved === null ? { ok: false, message: "That post is no longer waiting." } : { ok: true, post: publicPost(saved) };
  }
  const claimed = await posts(db).findOneAndUpdate({ postId, status: "ready" }, { $set: { status: "publishing", updatedAt: now.toISOString() } }, { returnDocument: "after", projection: { _id: 0 } });
  if (claimed === null) {
    return { ok: false, message: "That post is no longer waiting." };
  }
  const sent = await sendClaimed(db, env, claimed, true, now);
  return { ok: true, post: publicPost(sent) };
}

export async function runSocialPass(db: Db, env: AppEnv, now: Date): Promise<void> {
  await publishScheduled(db, env, now);
  await openDueSlots(db, env, now);
}

export async function readSocialImage(db: Db, imageId: string): Promise<Buffer | null> {
  if (!/^[0-9a-f-]{36}$/i.test(imageId)) {
    return null;
  }
  const row = await images(db).findOne({ imageId }, { projection: { _id: 0, bytes: 1 } });
  if (row === null) {
    return null;
  }
  const raw = row.bytes;
  if (Buffer.isBuffer(raw)) {
    return raw;
  }
  if (raw instanceof Binary) {
    const length = raw.length();
    return Buffer.from(raw.buffer.subarray(0, length));
  }
  return null;
}

async function publishScheduled(db: Db, env: AppEnv, now: Date): Promise<void> {
  const settings = await clockOf(db);
  const due = await posts(db).find({ status: "scheduled", scheduledFor: { $lte: now.toISOString() } }, { projection: { _id: 0 } }).toArray();
  for (const post of due) {
    const account = await accounts(db).findOne({ targetId: post.targetId });
    if (account === null) {
      await mark(db, post.postId, { status: "failed", failure: "The Page was disconnected." }, now);
      continue;
    }
    const facebookPaused = post.networks.includes("facebook") && account.status === "needs_reconnect";
    const instagramPaused = post.networks.includes("instagram") && account.igStatus === "needs_reconnect";
    if (facebookPaused || instagramPaused) {
      const when = post.scheduledFor === null ? null : new Date(post.scheduledFor);
      if (when !== null && !sameLocalDate(when, now, settings.timezone)) {
        await mark(db, post.postId, { status: "failed", failure: facebookPaused ? "The Facebook connection expired. Connect the Page again." : "The Instagram connection expired. Connect Instagram again." }, now);
      }
      continue;
    }
    if (!publishAllowed({ accountStatus: "connected", source: post.source, autopostOn: settings.social.enabled })) {
      await mark(db, post.postId, { status: "failed", failure: "Social autopost is off." }, now);
      continue;
    }
    const claimed = await posts(db).findOneAndUpdate({ postId: post.postId, status: "scheduled" }, { $set: { status: "publishing", updatedAt: now.toISOString() } }, { returnDocument: "after", projection: { _id: 0 } });
    if (claimed !== null) {
      await sendClaimed(db, env, claimed, settings.social.enabled, now);
    }
  }
}

async function openDueSlots(db: Db, env: AppEnv, now: Date): Promise<void> {
  const settings = await clockOf(db);
  const profile = await readProfile(db);
  if (profile === null) {
    return;
  }
  const takenRows = await posts(db).find({ targetId: profile.targetId, slot: { $type: "string" } }, { projection: { slot: 1 } }).toArray();
  const taken = new Set(takenRows.flatMap((row) => row.slot === null ? [] : [row.slot]));
  const starts = await socialStarts(db, settings, now);
  const keys = dueSlotKeys(settings.social.times, settings.timezone, now, taken, starts);
  const account = await accounts(db).findOne({ targetId: profile.targetId });
  for (const slot of keys) {
    if (!settings.social.enabled) {
      await miss(db, profile.targetId, account?.accountId ?? "none", slot, ["facebook"], "Social autopost is off.", now);
      continue;
    }
    const networks: SocialNetwork[] = [];
    if (account?.status === "connected") {
      networks.push("facebook");
    }
    if (account?.igStatus === "connected") {
      networks.push("instagram");
    }
    if (account === null || networks.length === 0) {
      const failure = account?.status === "needs_reconnect" ? "The Facebook connection expired. Connect the Page again." : account?.igStatus === "needs_reconnect" ? "The Instagram connection expired. Connect Instagram again." : "Connect Facebook or Instagram from the Profile first.";
      await miss(db, profile.targetId, account?.accountId ?? "none", slot, ["facebook"], failure, now);
      continue;
    }
    const post = emptyPost(profile.targetId, account.accountId, networks, "autopost", slot, "", now);
    post.status = "publishing";
    try {
      await posts(db).insertOne(post);
    } catch (error) {
      if (duplicate(error)) {
        continue;
      }
      throw error;
    }
    const made = await compose(db, env, profile, autopostTopic(profile, slot), now);
    if (!made.ok) {
      await mark(db, post.postId, { status: "failed", failure: made.message }, now);
      continue;
    }
    const fresh = await clockOf(db);
    if (!fresh.social.enabled) {
      await mark(db, post.postId, { status: "failed", failure: "Social autopost is off.", caption: made.caption, imageId: made.imageId, topic: made.topic }, now);
      continue;
    }
    const claimed = await posts(db).findOneAndUpdate({ postId: post.postId }, { $set: { caption: made.caption, imageId: made.imageId, topic: made.topic, updatedAt: now.toISOString() } }, { returnDocument: "after", projection: { _id: 0 } });
    if (claimed !== null) {
      await sendClaimed(db, env, claimed, true, now);
    }
  }
}

async function sendClaimed(db: Db, env: AppEnv, post: PostDoc, autopostOn: boolean, now: Date): Promise<PostDoc> {
  const account = await accounts(db).findOne({ targetId: post.targetId });
  const facebookReady = account !== null && post.networks.includes("facebook") && account.status === "connected";
  const instagramReady = account !== null && post.networks.includes("instagram") && account.igStatus === "connected";
  if (account === null || post.source === "autopost" && !autopostOn || !facebookReady && !instagramReady || post.imageId === null || post.caption.trim().length === 0) {
    const failure = post.source === "autopost" && !autopostOn ? "Social autopost is off." : account === null ? "The Page was disconnected." : "The post could not be published.";
    return mark(db, post.postId, { status: "failed", failure }, now);
  }
  const imageUrl = `${env.appOrigin}/api/social/media/${post.imageId}`;
  const problems: string[] = [];
  let facebookId = post.facebookId;
  let instagramId = post.instagramId;
  if (post.networks.includes("facebook") && facebookId === null) {
    const token = openSeal(env.sessionSecret, account.tokenSeal);
    if (account.status !== "connected" || token === null) {
      if (account.status === "connected") {
        await accounts(db).updateOne({ targetId: account.targetId }, { $set: { status: "needs_reconnect", updatedAt: now.toISOString() } });
      }
      problems.push("Facebook: The Facebook connection expired. Connect the Page again.");
    } else {
      const sent = await publishFacebook({ pageId: account.pageId, token, imageUrl, caption: post.caption });
      if (sent.ok) {
        facebookId = sent.id;
      } else {
        const outcome = outcomeMessage(sent);
        problems.push(`Facebook: ${outcome.message}`);
        if (outcome.reconnect) {
          await accounts(db).updateOne({ targetId: account.targetId }, { $set: { status: "needs_reconnect", updatedAt: now.toISOString() } });
        }
      }
    }
  }
  if (post.networks.includes("instagram") && instagramId === null) {
    const token = typeof account.igTokenSeal === "string" && account.igTokenSeal.length > 0 ? openSeal(env.sessionSecret, account.igTokenSeal) : null;
    if (account.igStatus !== "connected" || token === null || account.igUserId === null) {
      if (account.igStatus === "connected") {
        await accounts(db).updateOne({ targetId: account.targetId }, { $set: { igStatus: "needs_reconnect", updatedAt: now.toISOString() } });
      }
      problems.push("Instagram: The Instagram connection expired. Connect Instagram again.");
    } else {
      const sent = await publishInstagram({ igUserId: account.igUserId, token, imageUrl, caption: post.caption });
      if (sent.ok) {
        instagramId = sent.id;
      } else {
        const outcome = outcomeMessage(sent);
        problems.push(`Instagram: ${outcome.message}`);
        if (outcome.reconnect) {
          await accounts(db).updateOne({ targetId: account.targetId }, { $set: { igStatus: "needs_reconnect", updatedAt: now.toISOString() } });
        }
      }
    }
  }
  const status: SocialStatus = problems.length === 0 ? "posted" : "failed";
  const published = [facebookId !== null ? "Facebook published." : "", instagramId !== null ? "Instagram published." : ""].filter((item) => item.length > 0).join(" ");
  const failure = problems.length === 0 ? null : `${published} ${problems.join(" ")}`.trim();
  const saved = await mark(db, post.postId, { status, failure, facebookId, instagramId }, now);
  await insertAudit(db, { action: status === "posted" ? "social_posted" : "social_failed", actor: post.source === "autopost" ? "scheduler" : "admin", targetId: post.targetId, at: now, details: { postId: post.postId, status } });
  return saved;
}

async function compose(db: Db, env: AppEnv, profile: ClientProfile, topic: string, now: Date): Promise<{ ok: true; topic: string; caption: string; imageId: string } | { ok: false; message: string }> {
  const settings = await readSettings(db);
  const starting = await budgetFromUsage(db, now, settings?.tokenBudget ?? DEFAULT_TOKEN_BUDGET, settings?.costBudget ?? DEFAULT_COST_BUDGET);
  const researchTask = resolveTask(env, settings, "research");
  const researched = await researchBrief({
    topic,
    sourceUrls: [...profile.competitorUrls, ...profile.sourceUrls].slice(0, 2),
    provider: openAiResearch({ model: researchTask.model, apiKey: env.aiApiKey ?? "", baseUrl: env.aiBaseUrl, timeoutMs: Math.min(researchTask.timeoutMs, 30_000) }),
    fetchPage: publicFetcher(env),
    budget: starting,
    now,
  });
  for (const usage of researched.usage) {
    await insertUsage(db, { task: "research", model: researchTask.model, status: researched.ok ? "succeeded" : "failed", usage }, now);
  }
  if (!researched.ok && researched.message === "The daily AI budget has been reached.") {
    return { ok: false, message: researched.message };
  }
  const budget = researched.usage.reduce(addKnownUsage, starting);
  const notes = researched.ok ? researched.brief.notes : [];
  const corpus = [profile.businessName, ...profile.services, ...profile.serviceAreas, ...profile.locations, ...profile.allowedFacts, topic, ...notes.map((note) => `${note.quote} ${note.url}`)].join("\n");
  const writer = resolveTask(env, settings, "writer");
  const recent = await posts(db).find({ targetId: profile.targetId, caption: { $ne: "" } }, { projection: { caption: 1 } }).sort({ createdAt: -1 }).limit(5).toArray();
  const written = await callModel({
    task: "writer",
    modelTask: "writer",
    system: "Reply with one JSON object {\"caption\": string}. Write one short social caption of 150 to 280 characters about what is most relevant to this post and to the client's website. Use only the facts in the prompt. Do not add a price, address, phone number, statistic, or link. Do not include a website address.",
    prompt: `Business: ${profile.businessName}. Tone: ${profile.toneOfVoice || "clear"}. Services: ${profile.services.join("; ") || "none"}. Areas: ${profile.serviceAreas.join("; ") || "none"}. Facts: ${profile.allowedFacts.join(" ") || "none"}. Avoid: ${profile.topicsToAvoid.join("; ") || "none"}. Notes: ${notes.map((note) => note.quote).join(" | ") || "none"}. Topic: ${topic}. Do not repeat: ${recent.map((row) => row.caption).join(" | ") || "none"}.`,
    rejectMessage: "The caption could not stay within the known facts.",
    model: writer.model,
    allowPaid: writer.allowPaid,
    apiKey: env.aiApiKey,
    baseUrl: env.aiBaseUrl,
    timeoutMs: Math.min(writer.timeoutMs, 25_000),
    maxTokens: Math.max(writer.maxTokens, 400),
    budget,
    accept: (value) => typeof value.caption === "string" && captionOk(value.caption, corpus),
  });
  for (const call of written.calls) {
    await insertUsage(db, call, now);
  }
  if (!written.ok || typeof written.value.caption !== "string") {
    return { ok: false, message: written.ok ? "The caption could not stay within the known facts." : written.message };
  }
  const caption = cleanCaption(written.value.caption);
  const pictured = await picture(db, env, profile, topic, caption, headlineFrom(caption, profile.businessName), notes);
  if (!pictured.ok) {
    return pictured;
  }
  return { ok: true, topic, caption: withSiteLink(caption, profile.siteUrl), imageId: pictured.imageId };
}

function imagePrompt(profile: ClientProfile, topic: string, caption: string, notes: { quote: string }[]): string {
  const overview = notes.map((note) => note.quote.trim()).filter((quote) => quote.length > 0).slice(0, 4).join(" ").slice(0, 500);
  return [
    "A realistic photo that shows the subject of this social post.",
    `Business: ${profile.businessName}.`,
    `Topic: ${topic}.`,
    `Post: ${caption}`,
    `Research: ${overview.length > 0 ? overview : topic}.`,
    `Use ${profile.brandColors.primary} and ${profile.brandColors.secondary} only as small color accents.`,
    "Keep the top-left corner and the bottom edge visually simple.",
    "No words, letters, numbers, logos, prices, or street addresses in the image.",
  ].join(" ");
}

async function picture(db: Db, env: AppEnv, profile: ClientProfile, topic: string, caption: string, headline: string, notes: { quote: string }[]): Promise<{ ok: true; imageId: string } | { ok: false; message: string }> {
  if (env.aiApiKey === null) {
    return { ok: false, message: "The image could not be generated." };
  }
  const generated = await generateJpeg({
    apiKey: env.aiApiKey,
    baseUrl: env.aiBaseUrl,
    model: env.imageModel ?? "gpt-image-2.6-flare",
    prompt: imagePrompt(profile, topic, caption, notes),
  });
  if (!generated.ok) {
    return generated;
  }
  const logo = await readLogo(db);
  const branded = await brandJpeg(generated.jpeg, headline, logo === null ? null : bytesOf(logo.bytes));
  return storeImage(db, branded);
}

function bytesOf(value: unknown): Buffer | null {
  if (Buffer.isBuffer(value)) {
    return value;
  }
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  return null;
}

async function storeImage(db: Db, jpeg: Buffer): Promise<{ ok: true; imageId: string }> {
  const imageId = randomUUID();
  await images(db).insertOne({ imageId, bytes: new Binary(jpeg) });
  return { ok: true, imageId };
}

function appCredentials(env: AppEnv): { id: string; secret: string } | null {
  return env.facebookAppId === null || env.facebookAppSecret === null ? null : { id: env.facebookAppId, secret: env.facebookAppSecret };
}

async function saveAccount(db: Db, env: AppEnv, targetId: string, page: PageChoice, network: "facebook" | "instagram", now: Date): Promise<void> {
  const sealToken = seal(env.sessionSecret, page.pageToken);
  if (network === "instagram" && page.igUserId === null) {
    return;
  }
  const instagram = page.igUserId === null ? {} : { igUserId: page.igUserId, igUsername: page.igUsername, igTokenSeal: sealToken, igStatus: "connected" as const };
  const freshInstagram = page.igUserId === null ? { igUserId: null, igUsername: null, igTokenSeal: null, igStatus: null } : {};
  await accounts(db).updateOne({ targetId }, {
    $set: { pageId: page.pageId, pageName: page.pageName, tokenSeal: sealToken, status: "connected", ...instagram, updatedAt: now.toISOString() },
    $setOnInsert: { accountId: randomUUID(), targetId, ...freshInstagram },
  }, { upsert: true });
}

async function miss(db: Db, targetId: string, accountId: string, slot: string, networks: SocialNetwork[], failure: string, now: Date): Promise<void> {
  const post = emptyPost(targetId, accountId, networks, "autopost", slot, "", now);
  post.status = "failed";
  post.failure = failure;
  try {
    await posts(db).insertOne(post);
  } catch (error) {
    if (!duplicate(error)) {
      throw error;
    }
  }
}

async function mark(db: Db, postId: string, patch: Partial<PostDoc>, now: Date): Promise<PostDoc> {
  const saved = await posts(db).findOneAndUpdate({ postId }, { $set: { ...patch, updatedAt: now.toISOString() } }, { returnDocument: "after", projection: { _id: 0 } });
  if (saved === null) {
    throw new Error("The social post was not found.");
  }
  return saved;
}

async function socialStarts(db: Db, settings: ReturnType<typeof defaultAutopost>, now: Date): Promise<string[]> {
  if (settings.social.starts.length === settings.social.times.length) {
    return settings.social.starts;
  }
  const starts = settings.social.times.flatMap((time) => {
    const date = nextSocialDate(time, settings.timezone, now);
    return date === null ? [] : [date];
  });
  if (starts.length === settings.social.times.length) {
    await writeSocialStarts(db, starts);
  }
  return starts;
}

async function clockOf(db: Db): Promise<ReturnType<typeof defaultAutopost>> {
  const saved = await readSettings(db);
  return saved === null ? defaultAutopost() : withAutopost(saved).autopost;
}

function emptyPost(targetId: string, accountId: string, networks: SocialNetwork[], source: "autopost" | "custom", slot: string | null, topic: string, now: Date): PostDoc {
  const stamp = now.toISOString();
  return {
    postId: randomUUID(),
    targetId,
    accountId,
    networks,
    source,
    slot,
    topic,
    caption: "",
    imageId: null,
    status: "ready",
    scheduledFor: null,
    failure: null,
    facebookId: null,
    instagramId: null,
    createdAt: stamp,
    updatedAt: stamp,
  };
}

function publicPost(post: PostDoc): PublicPost {
  return {
    postId: post.postId,
    networks: post.networks,
    source: post.source,
    topic: post.topic,
    caption: post.caption,
    imageId: post.imageId,
    status: post.status,
    scheduledFor: post.scheduledFor,
    slot: post.slot,
    failure: post.failure,
    createdAt: post.createdAt,
  };
}

function autopostTopic(profile: ClientProfile, slot: string): string {
  const service = profile.services[0] ?? profile.businessName;
  const area = profile.serviceAreas[0] ?? "";
  return [profile.businessName, service, area, slot.slice(11)].filter((item) => item.trim().length > 0).join(" ");
}

function duplicate(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}
