import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { getDb } from "../db";
import { loadEnv } from "../env";
import { choosePage, createCustom, deliverCustom, disconnectAccount, finishConnect, hostIsPublic, readSocialImage, socialHome, startConnect } from "./service";

const draftBody = z.object({
  topic: z.string().trim().max(160).optional(),
  networks: z.array(z.enum(["facebook", "instagram"])).min(1).max(2),
}).strict();

const deliverBody = z.object({
  postId: z.string().uuid(),
  when: z.enum(["now", "later"]),
  at: z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/).optional(),
}).strict();

const chooseBody = z.object({ pageId: z.string().trim().min(1).max(40) }).strict();
const disconnectBody = z.object({ network: z.enum(["facebook", "instagram"]) }).strict();

export async function socialGet(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const env = loadEnv();
    const home = await socialHome(await getDb());
    res.status(200).json({ ...home, publicHost: hostIsPublic(env.appOrigin) });
  } catch (error) {
    next(error);
  }
}

export async function socialStart(network: "facebook" | "instagram", _req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await startConnect(await getDb(), loadEnv(), emailOf(res), network, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { url: result.url } : { error: { code: "SOCIAL", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function socialCallback(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const code = typeof req.query.code === "string" ? req.query.code : undefined;
    const state = typeof req.query.state === "string" ? req.query.state : undefined;
    const error = typeof req.query.error === "string" ? req.query.error : undefined;
    const path = await finishConnect(await getDb(), loadEnv(), emailOf(res), { code, state, error }, new Date());
    res.status(200).type("html").send(`<!doctype html><meta http-equiv="refresh" content="0;url=${path}"><title>Social</title><p><a href="${path}">Continue</a></p>`);
  } catch (error) {
    next(error);
  }
}

export async function socialChoose(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = chooseBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose a Page." } });
      return;
    }
    const result = await choosePage(await getDb(), loadEnv(), emailOf(res), parsed.data.pageId, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { ok: true } : { error: { code: "SOCIAL", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function socialDisconnect(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = disconnectBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose Facebook or Instagram." } });
      return;
    }
    const result = await disconnectAccount(await getDb(), emailOf(res), parsed.data.network, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { ok: true } : { error: { code: "SOCIAL", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function socialDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = draftBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose Facebook, Instagram, or both." } });
      return;
    }
    const result = await createCustom(await getDb(), loadEnv(), emailOf(res), parsed.data.topic ?? "", parsed.data.networks, new Date());
    res.status(result.ok ? 201 : 400).json(result.ok ? { post: result.post } : { error: { code: "SOCIAL", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function socialDeliver(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = deliverBody.safeParse(req.body);
    if (!parsed.success || (parsed.data.when === "later" && parsed.data.at === undefined)) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose when to publish." } });
      return;
    }
    const result = await deliverCustom(await getDb(), loadEnv(), parsed.data.postId, parsed.data.when, parsed.data.at ?? null, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { post: result.post } : { error: { code: "SOCIAL", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function socialImage(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const imageId = typeof req.params.imageId === "string" ? req.params.imageId : "";
    const bytes = await readSocialImage(await getDb(), imageId);
    if (bytes === null) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "That image is not available." } });
      return;
    }
    res.status(200).type("image/jpeg").send(bytes);
  } catch (error) {
    next(error);
  }
}

function emailOf(res: Response): string {
  const user = res.locals.user as { email?: string } | undefined;
  return user?.email ?? "admin";
}
