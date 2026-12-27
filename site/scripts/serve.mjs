// Serves dist/ for the browser tests, the way the host does: a folder answers with its index.html, and an unknown
// address gets 404.html with status 404. `node scripts/serve.mjs [port]`: with no port, or 0, the system gives a free
// one, and the line it prints names it (playwright.config.ts reads that line).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const root = path.resolve("dist"), port = Number(process.argv[2] ?? 0);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/vnd.microsoft.icon",
  ".woff2": "font/woff2", ".csv": "text/csv; charset=utf-8", ".txt": "text/plain; charset=utf-8" };
// Apply the built _headers to browser tests and verification journeys, including the CSP.
// The site uses exact paths and trailing wildcards only, with one value per header.
const rules = [];
for (const line of fs.readFileSync(path.join(root, "_headers"), "utf8").split("\n")) {
  if (line.startsWith("/")) rules.push({ pattern: line, headers: {} });
  else if (line.startsWith("  ")) {
    const colon = line.indexOf(":");
    rules.at(-1).headers[line.slice(2, colon)] = line.slice(colon + 1).trim();
  }
}
const server = http.createServer((req, res) => {
  if (req.method === "POST") return res.writeHead(204).end(); // an action, which the host's worker counts
  const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
  for (const { pattern, headers } of rules) {
    if (pattern.endsWith("*") ? url.startsWith(pattern.slice(0, -1)) : url === pattern) {
      for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    }
  }
  let file = path.join(root, url);
  if (!file.startsWith(root)) file = root;
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
  const found = fs.existsSync(file);
  if (!found) {
    file = path.join(root, "404.html");
    res.setHeader("Cache-Control", "no-store");
  }
  res.writeHead(found ? 200 : 404, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
server.listen(port, "127.0.0.1", () => console.log(`dist/ on http://127.0.0.1:${server.address().port}`));
