import { takeOver } from "@/lib/server/races";

/** The race server's address on Vercel. Everywhere else it runs beside the website instead. */
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!takeOver(req)) return Response.json({ error: "Connect with a WebSocket" }, { status: 426, headers: { upgrade: "websocket" } });
  // The connection has been answered already; this only ends the handler
  return new Response(null, { status: 204 });
}
