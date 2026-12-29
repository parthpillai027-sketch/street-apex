import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { createApp } from "./app";
import { saveRace } from "./persist";

/** Attach the race server to an HTTP server, and close both cleanly when the process is told to stop. */
export function startRaces(http: Server) {
  const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const secret = process.env.JWT_SECRET ?? "";
  if (secret.length < 16) {
    console.error("JWT_SECRET is missing or too short. On your computer run `npm run setup`; on a host add it to the app's variables.");
    process.exit(1);
  }

  const db = new PrismaClient();
  const app = createApp(http, {
    secret,
    origins: (process.env.WEB_ORIGIN ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    onFinished: (race) => saveRace(db, race),
  });
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => {
      void app.close().then(() => db.$disconnect()).then(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    });
  }
}
