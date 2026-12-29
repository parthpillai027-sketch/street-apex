// What Vercel runs. With a Postgres database attached it builds the whole game; until then, the solo game.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env, VERCEL: "1" };
const run = (cmd, args, cwd = root, extra = {}) => {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...env, ...extra } });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const web = path.join(root, "web");

if (!/^postgres(ql)?:/.test(env.DATABASE_URL ?? "")) {
  console.log("\nNo Postgres database is connected to this project, so this is the SOLO game only.\nFor multiplayer and leaderboards: open Storage, connect a Neon database, then redeploy.\n");
  run("npx", ["prisma", "generate"]);
  run("npx", ["next", "build"], web, { NEXT_PUBLIC_SOLO: "1" });
} else {
  env.DIRECT_URL = env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING || env.DATABASE_URL;
  const schema = ["--schema", "prisma/postgres/schema.prisma"];
  run("node", ["scripts/postgres-schema.mjs"]);
  run("npx", ["prisma", "generate", ...schema]);
  run("npx", ["prisma", "migrate", "deploy", ...schema]);
  run("npx", ["tsx", "prisma/seed.ts"]);
  run("npx", ["next", "build"], web);
}
