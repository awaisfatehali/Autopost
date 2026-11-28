import path from "node:path";

import { loadEnvFile } from "../env-file";
import { loadEnv } from "../env";
import { getDb, closeDb } from "../db";
import { workerPass } from "./pass";
import { schedulerDecision } from "../settings/schema";

loadEnvFile(path.resolve(__dirname, "../../.env"));
const env = loadEnv();
void env;
const decision = schedulerDecision();
process.stdout.write(`${JSON.stringify({ event: "worker.start", scheduler: decision.reason })}\n`);

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function main(): Promise<void> {
  let running = true;
  process.on("SIGINT", () => {
    running = false;
  });
  process.on("SIGTERM", () => {
    running = false;
  });

  while (running) {
    try {
      const db = await getDb();
      await workerPass(db, "worker", new Date());
    } catch (error: unknown) {
      await closeDb().catch(() => undefined);
      const name = error instanceof Error ? error.name : "Error";
      process.stderr.write(`${JSON.stringify({ event: "worker.db", name, message: "The database connection failed. The worker will try again." })}\n`);
    }
    if (running) {
      await delay(2000);
    }
  }

  await closeDb();
}

main().catch(() => {
  process.stderr.write(`${JSON.stringify({ event: "worker.stopped" })}\n`);
  process.exit(1);
});
