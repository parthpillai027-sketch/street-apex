import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { createApp } from "./app";
import { saveRace } from "./persist";

const envFile = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const secret = process.env.JWT_SECRET ?? "";
if (secret.length < 16) {
  console.error("JWT_SECRET is missing or too short. Run `npm run setup` from the project root first.");
  process.exit(1);
}

const db = new PrismaClient();
const http = createServer((req, res) => {
  const ok = req.url === "/health";
  res.writeHead(ok ? 200 : 404, { "content-type": "text/plain" }).end(ok ? "ok" : "Street Apex race server");
});
const app = createApp(http, {
  secret,
  origins: (process.env.WEB_ORIGIN ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  onFinished: (race) => saveRace(db, race),
});

const port = Number(process.env.SOCKET_PORT ?? 4000);
http.listen(port, () => console.log(`Race server listening on :${port}`));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.once(sig, () => {
    void app.close().then(() => db.$disconnect()).then(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
