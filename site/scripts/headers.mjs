// Hash the exact script bodies Astro emitted, including whitespace. The same scripts occur on
// hundreds of pages, so a single policy covers every HTML response, including the bare address.
import { createHash } from "node:crypto";
import fs from "node:fs";

const hashes = new Set();
for (const file of fs.globSync("dist/**/*.html", { exclude: ["dist/posters", "dist/cards"] })) {
  const html = fs.readFileSync(file, "utf8");
  for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (body) hashes.add(`'sha256-${createHash("sha256").update(body).digest("base64")}'`);
  }
}
const policy = fs.readFileSync("public/_headers", "utf8")
  .replace("script-src 'self'", `script-src 'self' ${[...hashes].sort().join(" ")}`);
if (!hashes.size || !policy.includes("'sha256-")) throw new Error("Missing script hashes in _headers");
for (const [i, line] of policy.split("\n").entries()) {
  if (line.length > 2000) throw new Error(`_headers line ${i + 1} exceeds Cloudflare’s 2,000-character limit (${line.length})`);
}
fs.writeFileSync("dist/_headers", policy);
