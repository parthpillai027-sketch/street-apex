import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// One .env at the repo root serves Next, the socket server and Prisma.
const root = path.resolve(process.cwd(), "..");
if (existsSync(path.join(root, ".env"))) process.loadEnvFile(path.join(root, ".env"));

const config: NextConfig = {
  transpilePackages: ["@apex/shared"],
  turbopack: { root },
  outputFileTracingRoot: root,
  env: { NEXT_PUBLIC_SOCKET_URL: process.env.NEXT_PUBLIC_SOCKET_URL ?? "" },
};
export default config;
