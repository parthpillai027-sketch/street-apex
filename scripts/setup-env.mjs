// Creates .env from .env.example with a random JWT secret. Never overwrites an existing file.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const root = new URL("../", import.meta.url);
const env = new URL(".env", root);
if (existsSync(env)) {
  console.log(".env already exists, leaving it alone");
} else {
  const secret = randomBytes(48).toString("base64url");
  const text = readFileSync(new URL(".env.example", root), "utf8").replace('JWT_SECRET=""', `JWT_SECRET="${secret}"`);
  writeFileSync(env, text, { mode: 0o600 });
  console.log("Created .env with a fresh JWT_SECRET");
}
