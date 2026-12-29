/**
 * Production: the website and the race server in one process on one port, so any host that
 * gives an app a single address can run the whole game. In development they stay apart.
 */
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import next from "next";
import { startRaces } from "./races";

const port = Number(process.env.PORT ?? 3000);
const app = next({ dev: false, dir: fileURLToPath(new URL("../../web", import.meta.url)) });
let handle: ReturnType<typeof app.getRequestHandler> | null = null;

const http = createServer((req, res) => {
  if (!handle || req.url === "/health") res.writeHead(handle ? 200 : 503, { "content-type": "text/plain" }).end(handle ? "ok" : "starting");
  else void handle(req, res);
});
startRaces(http);
await app.prepare();
handle = app.getRequestHandler();
http.listen(port, () => console.log(`Street Apex on port ${port}`));
