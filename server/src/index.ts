/** The race server on its own port, for development. */
import { createServer } from "node:http";
import { startRaces } from "./races";

const http = createServer((req, res) => {
  const ok = req.url === "/health";
  res.writeHead(ok ? 200 : 404, { "content-type": "text/plain" }).end(ok ? "ok" : "Street Apex race server");
});
startRaces(http);
const port = Number(process.env.SOCKET_PORT ?? 4000);
http.listen(port, () => console.log(`Race server listening on :${port}`));
