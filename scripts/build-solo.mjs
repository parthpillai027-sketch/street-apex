// Builds the solo game as plain files in web/out, for any static host. Vercel runs this (see vercel.json).
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

rmSync("web/out", { recursive: true, force: true });
const r = spawnSync("npx", ["next", "build"], { cwd: "web", stdio: "inherit", env: { ...process.env, NEXT_PUBLIC_SOLO: "1" } });
if (r.status !== 0) process.exit(r.status ?? 1);
// The studio page is a development tool
for (const f of ["studio", "studio.html", "studio.txt"]) rmSync(`web/out/${f}`, { recursive: true, force: true });
console.log("Solo site is in web/out");
