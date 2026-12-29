// What a host runs: bring the database up to date on its permanent disk, then start the game.
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";

const env = { ...process.env };
// Railway names the attached volume here
const disk = env.RAILWAY_VOLUME_MOUNT_PATH;
if (!env.DATABASE_URL) {
  if (!disk) console.warn("WARNING: no volume is attached, so driver names and leaderboards will be lost at the next deploy.");
  env.DATABASE_URL = `file:${path.join(disk ?? "/tmp", "street-apex.db")}`;
}
if ((env.JWT_SECRET ?? "").length < 16) {
  console.error("Add a JWT_SECRET variable: any random text of 32 characters or more.");
  process.exit(1);
}
for (const args of [["migrate", "deploy"], ["db", "seed"]]) {
  const r = spawnSync("npx", ["prisma", ...args], { env, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
// Straight to node, without npm in between, so a redeploy can stop it cleanly
const game = spawn(process.execPath, ["--import", "tsx", "src/start.ts"], { cwd: "server", env: { ...env, NODE_ENV: "production" }, stdio: "inherit" });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => game.kill(sig));
game.on("exit", (code) => process.exit(code ?? 0));
