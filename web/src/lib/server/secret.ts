import "server-only";
import { createHmac } from "node:crypto";

/** Signs logins. On Vercel it can be left out: the private database address then stands in for it. */
export function jwtSecret(): string {
  const s = process.env.JWT_SECRET;
  if (s && s.length >= 16) return s;
  const db = process.env.DATABASE_URL;
  if (process.env.VERCEL === "1" && db) return createHmac("sha256", db).update("street-apex logins").digest("base64url");
  throw new Error("JWT_SECRET is missing or too short. Run `npm run setup`.");
}
