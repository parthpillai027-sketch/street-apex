import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// One .env at the repo root serves Next, the socket server and Prisma.
const root = path.resolve(process.cwd(), "..");
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));

const solo = process.env.NEXT_PUBLIC_SOLO === "1";

const config: NextConfig = {
  // The solo site is plain files. Pages are .tsx and API routes .ts, so this leaves the API out.
  ...(solo ? { output: "export" as const, pageExtensions: ["tsx"] } : {}),
  transpilePackages: ["@apex/shared", "@apex/server"],
  serverExternalPackages: ["socket.io", "pg"],
  turbopack: { root },
  outputFileTracingRoot: root,
  env: { NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL ?? "", NEXT_PUBLIC_SOLO: solo ? "1" : "", NEXT_PUBLIC_VERCEL_RACES: process.env.VERCEL === "1" && !solo ? "1" : "" },
};
export default config;
