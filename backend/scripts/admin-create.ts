import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

import { MongoClient } from "mongodb";

import { loadEnvFile } from "../src/env-file";
import { loadEnv } from "../src/env";
import { ensureIndexes } from "../src/db";
import { hashPassword, passwordIssue } from "../src/auth/password";

async function main(): Promise<void> {
  loadEnvFile();
  const env = loadEnv();
  const email = await ask("Admin email: ");
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    process.stderr.write("Enter a valid email.\n");
    process.exit(1);
  }
  const password = await secret("Password: ");
  const issue = passwordIssue(password);
  if (issue !== null) {
    process.stderr.write(`${issue}\n`);
    process.exit(1);
  }
  const again = await secret("Repeat password: ");
  if (again !== password) {
    process.stderr.write("The passwords did not match.\n");
    process.exit(1);
  }

  const client = new MongoClient(env.mongoUri);
  await client.connect();
  const db = client.db();
  await ensureIndexes(db);
  const existing = await db.collection("admins").findOne({});
  if (existing !== null) {
    process.stderr.write("An admin already exists.\n");
    await client.close();
    process.exit(1);
  }
  await db.collection("admins").insertOne({
    adminId: crypto.randomUUID(),
    email: normalized,
    passwordHash: await hashPassword(password),
    role: "admin",
    failedLoginAttempts: 0,
    lockUntil: null,
    createdAt: new Date(),
  });
  await client.close();
  process.stdout.write("Admin created.\n");
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Admin creation failed.";
  process.stderr.write(`${message}\n`);
  process.exit(1);
});

async function ask(label: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stdout });
  const answer = await rl.question(label);
  rl.close();
  return answer;
}

function secret(label: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!stdin.isTTY) {
      reject(new Error("Run npm run admin:create in a terminal."));
      return;
    }
    stdout.write(label);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk: string): void => {
      if (chunk === "\u0003") {
        stdin.setRawMode(false);
        stdin.pause();
        reject(new Error("Cancelled."));
        return;
      }
      if (chunk === "\r" || chunk === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.off("data", onData);
        stdout.write("\n");
        resolve(value);
        return;
      }
      if (chunk === "\u007f" || chunk === "\b") {
        value = value.slice(0, -1);
        return;
      }
      if (chunk >= " " && !chunk.startsWith("\u001b")) {
        value += chunk;
      }
    };
    stdin.on("data", onData);
  });
}
