import type { NextFunction, Request, Response } from "express";
import { z } from "zod";

import { getDb } from "../db";
import { loadEnv } from "../env";
import {
  approveFix,
  closeFix,
  mergeFix,
  confirmScan,
  draftFix,
  listFixes,
  publishFix,
  readFix,
  refreshFix,
  runScan,
  scanSummary,
  testGithub,
  undoFix,
} from "./service";

const draftBody = z.object({
  ruleId: z.string().trim().min(1).max(80),
  pages: z.array(z.string().max(300)).max(500).optional(),
  values: z.record(z.string().max(200), z.string().max(200)).optional(),
  confirmCanonical: z.boolean().optional(),
}).strict();

const idBody = z.object({ fixId: z.string().uuid() }).strict();
const approveBody = idBody.extend({ hash: z.string().regex(/^[a-f0-9]{64}$/) }).strict();

export async function scanGet(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    res.status(200).json(await scanSummary(await getDb(), loadEnv(), new Date()));
  } catch (error) {
    next(error);
  }
}

export async function scanPost(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await runScan(await getDb(), loadEnv(), actor(res), new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function scanConfirm(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await confirmScan(await getDb(), actor(res), new Date());
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function fixesGet(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const fixId = typeof req.query.fixId === "string" ? req.query.fixId : "";
    if (fixId.length > 0) {
      const fix = await readFix(await getDb(), fixId);
      if (fix === null) {
        res.status(404).json({ error: { code: "NOT_FOUND", message: "That fix was not found." } });
        return;
      }
      res.status(200).json({ fix });
      return;
    }
    res.status(200).json({ fixes: await listFixes(await getDb()) });
  } catch (error) {
    next(error);
  }
}

export async function fixesDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = draftBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Check the fix request." } });
      return;
    }
    const result = await draftFix(await getDb(), loadEnv(), actor(res), new Date(), parsed.data);
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function fixesApprove(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = approveBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Approve the version you just reviewed." } });
      return;
    }
    const result = await approveFix(await getDb(), actor(res), new Date(), parsed.data.fixId, parsed.data.hash);
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function fixesOpen(req: Request, res: Response, next: NextFunction): Promise<void> {
  await act(req, res, next, publishFix);
}

export async function fixesMerge(req: Request, res: Response, next: NextFunction): Promise<void> {
  await act(req, res, next, mergeFix);
}

export async function fixesClose(req: Request, res: Response, next: NextFunction): Promise<void> {
  await act(req, res, next, closeFix);
}

export async function fixesUndo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = idBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose a fix." } });
      return;
    }
    const result = await undoFix(await getDb(), loadEnv(), actor(res), new Date(), parsed.data.fixId);
    if (!result.ok && "diff" in result) {
      res.status(409).json({ error: { code: "CONFLICT", message: result.message, diff: result.diff } });
      return;
    }
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function fixesRefresh(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = idBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose a fix." } });
      return;
    }
    const result = await refreshFix(await getDb(), loadEnv(), new Date(), parsed.data.fixId, true);
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

export async function githubTest(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const result = await testGithub(await getDb(), loadEnv());
    if (!result.ok) {
      res.status(400).json({ error: { code: "VALIDATION", message: result.message } });
      return;
    }
    const writable = result.contents === "write" && result.pullRequests === "write";
    res.status(200).json({
      contents: result.contents,
      pullRequests: result.pullRequests,
      message: writable
        ? "The installation can create branches and pull requests. No branch was created."
        : "The installation is missing Contents or Pull requests write permission.",
    });
  } catch (error) {
    next(error);
  }
}

async function act(
  req: Request,
  res: Response,
  next: NextFunction,
  run: (db: Awaited<ReturnType<typeof getDb>>, env: ReturnType<typeof loadEnv>, actor: string, now: Date, fixId: string) => Promise<{ ok: true; fix: unknown } | { ok: false; message: string }>,
): Promise<void> {
  try {
    const parsed = idBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "VALIDATION", message: "Choose a fix." } });
      return;
    }
    const result = await run(await getDb(), loadEnv(), actor(res), new Date(), parsed.data.fixId);
    res.status(result.ok ? 200 : 400).json(result.ok ? result : { error: { code: "VALIDATION", message: result.message } });
  } catch (error) {
    next(error);
  }
}

function actor(res: Response): string {
  const user = res.locals.user as { email?: string } | undefined;
  return user?.email ?? "admin";
}
