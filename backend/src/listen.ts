import { getDb } from "./db";
import { loadEnvFile } from "./env-file";
import { loadEnv } from "./env";
import { createServer } from "./server";

loadEnvFile();
const env = loadEnv();
const app = createServer(env);
const dbStarted = Date.now();
getDb().then(() => {
  if (env.nodeEnv !== "production") {
    process.stdout.write(`${JSON.stringify({ event: "db.prime", ms: Date.now() - dbStarted })}\n`);
  }
  app.listen(env.port, env.host, () => {
    process.stdout.write(`${JSON.stringify({ event: "api.listen", host: env.host, port: env.port })}\n`);
  });
}).catch((error: unknown) => {
  const name = error instanceof Error ? error.name : "Error";
  process.stderr.write(`${JSON.stringify({ event: "db.fail", name })}\n`);
  process.exit(1);
});
