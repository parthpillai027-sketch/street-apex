import "server-only";
import { NextResponse } from "next/server";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Wraps a handler so thrown ApiErrors become JSON and anything else a plain 500. */
export function route<A extends unknown[]>(fn: (req: Request, ...rest: A) => Promise<unknown>) {
  return async (req: Request, ...rest: A) => {
    try {
      const out = await fn(req, ...rest);
      return out instanceof Response ? out : NextResponse.json(out);
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: "Something broke on our side. Try again." }, { status: 500 });
    }
  };
}

export async function body(req: Request): Promise<Record<string, unknown>> {
  // JSON only: a cross-site form cannot send this content type without a CORS preflight.
  if (!req.headers.get("content-type")?.includes("application/json")) throw new ApiError(415, "Send JSON");
  const v: unknown = await req.json().catch(() => null);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new ApiError(400, "Send a JSON object");
  return v as Record<string, unknown>;
}

// In-memory sliding window. Enough for one process; put a shared store behind it to scale out.
const hits = new Map<string, number[]>();
export function rateLimit(req: Request, bucket: string, max: number, windowMs = 60_000) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) throw new ApiError(429, "Too many tries. Wait a minute.");
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v[v.length - 1]! > windowMs) hits.delete(k);
}
