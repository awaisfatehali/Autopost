import { timingSafeEqual } from "node:crypto";

import type { Request, Response } from "express";

import { getDb } from "./db";
import { loadEnv } from "./env";
import { createServer } from "./server";
import { workerPass } from "./worker/pass";

export function createVercelApp() {
  const app = createServer(loadEnv());
  app.get("/api/internal/worker", async (req: Request, res: Response) => {
    if (!cronOk(req.header("authorization"))) {
      res.status(401).json({ error: { code: "UNAUTHENTICATED", message: "Request was rejected." } });
      return;
    }
    try {
      const jobId = await workerPass(await getDb(), "scheduler", new Date());
      res.status(200).json({ ok: true, jobId });
    } catch {
      res.status(503).json({ error: { code: "UNAVAILABLE", message: "The worker pass did not finish." } });
    }
  });
  return app;
}

function cronOk(header: string | undefined): boolean {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (secret.length < 16 || token.length !== secret.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(token), Buffer.from(secret));
}
