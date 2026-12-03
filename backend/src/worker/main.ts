import path from "node:path";

import { loadEnvFile } from "../env-file";
import { loadEnv } from "../env";
import { getDb, closeDb } from "../db";
import { workerPass } from "./pass";

loadEnvFile(path.resolve(__dirname, "../../.env"));
const env = loadEnv();
void env;
process.stdout.write(`${JSON.stringify({ event: "worker.start" })}\n`);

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
      const code = typeof error === "object" && error !== null && "code" in error && typeof (error as { code?: unknown }).code === "string" ? (error as { code: string }).code : "";
      process.stderr.write(`${JSON.stringify({ event: "worker.db", name, code, message: "The database connection failed. The worker will try again." })}\n`);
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
