// Writes prisma/postgres/schema.prisma: the same tables as prisma/schema.prisma, for Postgres, plus the live rooms.
import { readFileSync, writeFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../prisma/${f}`, import.meta.url), "utf8");
const base = read("schema.prisma");
const pg = base
  .replace(/^\/\/.*\n/gm, "")
  .replace('provider = "sqlite"\n  url      = env("DATABASE_URL")', 'provider  = "postgresql"\n  url       = env("DATABASE_URL")\n  directUrl = env("DIRECT_URL")');
if (!pg.includes("directUrl")) throw new Error("prisma/schema.prisma has changed shape; update scripts/postgres-schema.mjs");
writeFileSync(new URL("../prisma/postgres/schema.prisma", import.meta.url), `// Made by scripts/postgres-schema.mjs. Do not edit.\n${pg}${read("postgres/live-room.prisma.txt")}`);
