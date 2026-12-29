import "server-only";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { createApp } from "@apex/server/app";
import { postgresLink } from "@apex/server/link";
import { saveRace } from "@apex/server/persist";
import { db } from "./db";
import { directUrl } from "./direct-url";
import { jwtSecret } from "./secret";

interface Upgrade {
  req: IncomingMessage;
  socket: Duplex;
  head: Buffer;
}
/** What Vercel gives a function about the request it is serving; `@vercel/functions` reads the same place. */
const CONTEXT = Symbol.for("@vercel/request-context");
type Context = { get?: () => { upgradeWebSocket?: () => Upgrade } | undefined };

let app: ReturnType<typeof createApp> | undefined;
/** The race server inside this copy of the website. Every copy has one, and they work together through the database. */
function races() {
  if (app) return app;
  // Never listens: Vercel owns the port and hands over connections one by one
  const http = createServer();
  const link = postgresLink(randomUUID().replaceAll("-", ""), directUrl());
  app = createApp(http, { secret: jwtSecret(), origins: [], link, onFinished: (race) => saveRace(db, race) });
  // Vercel is retiring this copy: pass its races on
  process.once("SIGTERM", () => {
    void app?.close();
    app = undefined;
  });
  return app;
}

/** Hands this request's connection to the race server. False when it is not a WebSocket, or not on Vercel. */
export function takeOver(req: Request): boolean {
  if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return false;
  const ctx = (globalThis as { [CONTEXT]?: Context })[CONTEXT]?.get?.();
  if (!ctx?.upgradeWebSocket) return false;
  const { io } = races();
  const { req: raw, socket, head } = ctx.upgradeWebSocket();
  io.engine.handleUpgrade(raw, socket, head);
  return true;
}
