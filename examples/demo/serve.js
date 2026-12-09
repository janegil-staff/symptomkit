// examples/demo/serve.js
//
// Serves the demo: npm run demo → http://localhost:3500
// The page is plain HTML and ES modules; this only hands out the files
// (the demo itself and symptomkit's src/). Nothing is sent to the server.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.PORT ?? 3500);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json" };
const allowed = [path.join(root, "examples", "demo") + path.sep, path.join(root, "src") + path.sep];

http
  .createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/") {
      res.writeHead(302, { location: "/examples/demo/" }).end();
      return;
    }
    let file = path.resolve(root, "." + path.posix.normalize(decodeURIComponent(url.pathname)));
    if (url.pathname.endsWith("/")) file = path.join(file, "index.html");
    if (!allowed.some((dir) => file.startsWith(dir)) || file.endsWith("serve.js")) {
      res.writeHead(404).end("Not found");
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(body);
    } catch {
      res.writeHead(404).end("Not found");
    }
  })
  .listen(port, () => console.log(`symptomkit demo on http://localhost:${port}`));
