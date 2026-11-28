import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { getDb } from "../db";
import { loadEnv } from "../env";
import { loadPageSuggestions } from "./page-suggestions";
import { editContent, listContent, publishContent, queueDraft, suggestTopics } from "./service";
import type { PageType } from "./draft";

const topicBody = z.object({ topic: z.string().trim().min(2).max(160), pageType: z.enum(["post", "service", "location", "faq", "landing"]).optional() }).strict();
const editBody = z.object({
  draftId: z.string().uuid(),
  title: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().min(1).max(160).optional(),
  slug: z.string().trim().min(1).max(80).optional(),
  bodyHtml: z.string().max(40_000).optional(),
  reviewed: z.boolean().optional(),
  confirm: z.string().max(200).optional(),
}).strict();
const idBody = z.object({ draftId: z.string().uuid() }).strict();

export async function blogList(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.status(200).json(await listContent(await getDb(), "blog"));
  } catch (error) {
    next(error);
  }
}

export async function pageSuggestions(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.status(200).json(await loadPageSuggestions(await getDb()));
  } catch (error) {
    next(error);
  }
}

export async function pageList(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.status(200).json(await listContent(await getDb(), "page"));
  } catch (error) {
    next(error);
  }
}

export async function blogTopics(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await suggestTopics(await getDb(), loadEnv(), emailOf(res), new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { topics: result.topics } : { error: { code: "DRAFT", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function blogQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
  await queue(req, res, next, "blog", "post");
}

export async function pageQueue(req: Request, res: Response, next: NextFunction): Promise<void> {
  const parsed = topicBody.safeParse(req.body);
  const pageType = parsed.success ? parsed.data.pageType ?? "service" : "service";
  await queue(req, res, next, "page", pageType);
}

export async function contentEdit(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = editBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Check the title, description, slug, and body." } });
      return;
    }
    const result = await editContent(await getDb(), parsed.data.draftId, parsed.data, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { draft: result.draft } : { error: { code: "DRAFT", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function contentPublish(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = idBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose a draft." } });
      return;
    }
    const result = await publishContent(await getDb(), loadEnv(), emailOf(res), parsed.data.draftId, new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? { draft: result.draft, fixId: result.fixId } : { error: { code: "DRAFT", message: result.message } });
  } catch (error) {
    next(error);
  }
}

async function queue(req: Request, res: Response, next: NextFunction, kind: "blog" | "page", fallback: PageType): Promise<void> {
  try {
    const parsed = topicBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Enter a topic." } });
      return;
    }
    const result = await queueDraft(await getDb(), kind, parsed.data.pageType ?? fallback, parsed.data.topic, new Date());
    res.status(result.ok ? 201 : 400).json(result.ok ? { draft: result.draft } : { error: { code: "DRAFT", message: result.message } });
  } catch (error) {
    next(error);
  }
}

function emailOf(res: Response): string {
  const user = res.locals.user as { email?: string } | undefined;
  return user?.email ?? "admin";
}
