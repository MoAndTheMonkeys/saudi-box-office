// The public build, as the deploy will make it: published reports only, SBO_PUBLIC=1, no drafts.
// The real data may hold no draft at all, so this check turns the newest weeks of a copy into drafts and
// builds that: the newest weeks stay drafts and must not show a figure anywhere.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const data = path.resolve(".astro/public-data"), out = path.resolve(".astro/public-check");
fs.rmSync(data, { recursive: true, force: true });
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.resolve(process.env.SBO_DATA ?? "../data"), data, { recursive: true });
const files = fs.readdirSync(path.join(data, "reports")).filter((f) => f.endsWith(".json")).sort();
const cut = files[files.length - 9].slice(0, 10); // the last eight report weeks stay drafts
for (const f of files) {
  const p = path.join(data, "reports", f), r = JSON.parse(fs.readFileSync(p, "utf8"));
  r.state = r.end_date <= cut ? "published" : "draft";
  fs.writeFileSync(p, JSON.stringify(r));
}
const drafts = files.map((f) => f.slice(0, 10)).filter((e) => e > cut);
const env = { ...process.env, SBO_DATA: data, SBO_PUBLIC: "1" };
delete env.SBO_INCLUDE_DRAFTS;
execFileSync("pnpm", ["astro", "build", "--outDir", out], { env, stdio: ["ignore", "ignore", "inherit"] });

const fail = [];
const page = (p) => (fs.existsSync(path.join(out, p)) ? fs.readFileSync(path.join(out, p), "utf8") : null);
const json = JSON.parse(page("data/sbo.json"));
if (json.reports.some((r) => r.end_date > cut || r.state !== "published")) fail.push("sbo.json carries a report that is not published");
if (json.films.some((f) => f.runs.some((r) => r.weeks.some((w) => w > cut)))) fail.push("sbo.json carries a film week from an unpublished report");
for (const lang of ["en", "ar"]) {
  for (const e of drafts) if (page(`${lang}/week/${e}/index.html`) !== null) fail.push(`${lang}/week/${e}/ exists: a week after the last published one has a page`);
  const home = page(`${lang}/index.html`);
  if (!home || home.includes("noindex")) fail.push(`${lang}/ is missing or marked noindex`);
  if (home && /Private preview|معاينة خاصة/.test(home)) fail.push(`${lang}/ shows the preview banner`);
}
// Inspect the page the generator receives, before the card pages are removed.
const bilingual = page(path.join("card", "home", "site", "index.html"));
if (!bilingual?.includes("شباك التذاكر السعودي") || !bilingual.includes("Saudi Box Office")) fail.push("the root share card needs both languages");
if (drafts.some((end) => page("sitemap.xml").includes(`/week/${end}/`))) fail.push("the sitemap includes a draft week");
const bench = JSON.parse(page("data/bench.json"));
if (bench.through > cut || bench.runs.some((r) => r.rows.some((x) => x[0] > cut)) || bench.weeks.some((w) => w[0] > cut)) fail.push("bench.json carries a week from an unpublished report");
for (const csv of ["data/reports.csv", "data/entries.csv"]) if (drafts.some((e) => page(csv).includes(`\n${e},`))) fail.push(`${csv} carries a draft week`);
let refused = false;
try { execFileSync("pnpm", ["astro", "build", "--outDir", out + "-2"], { env: { ...env, SBO_INCLUDE_DRAFTS: "1" }, stdio: "ignore" }); } catch { refused = true; }
if (!refused) fail.push("a public build with SBO_INCLUDE_DRAFTS=1 was not refused");
for (const d of [data, out, out + "-2"]) fs.rmSync(d, { recursive: true, force: true });
if (fail.length) { console.error("public build check failed:\n  " + fail.join("\n  ")); process.exit(1); }
console.log(`public build check: passed (${json.reports.length} published reports through ${cut}, ${drafts.length} draft weeks kept out)`);
