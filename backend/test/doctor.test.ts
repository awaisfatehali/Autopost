import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { findFixedPasswordAdmins, fixedPasswordAdmin } from "../scripts/doctor";

test("a fixed password used to create an admin is a failure", () => {
  const source = [
    "const admins = db.",
    'collection("admins");',
    "const DEFAULT_PASSWORD = ",
    '"not-a-real-password";',
    "const passwordHash = await hash",
    "Password(DEFAULT_PASSWORD);",
  ].join("");
  const literal = ["db.", 'collection("admins"); await hash', 'Password("not-a-real-password");'].join("");
  assert.equal(fixedPasswordAdmin(source), true);
  assert.equal(fixedPasswordAdmin(literal), true);
});

test("typing the password at the prompt is allowed", () => {
  const source = readFileSync(path.resolve("scripts/admin-create.ts"), "utf8");
  assert.equal(fixedPasswordAdmin(source), false);
});

test("the repository has no fixed-password admin creator", () => {
  assert.deepEqual(findFixedPasswordAdmins(path.resolve("..")), []);
});
