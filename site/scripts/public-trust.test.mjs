// What the public build promises on every page and in every download, read from dist/ without a browser: what is licensed
// and credited, what stays private, where every link leads, and what a search engine is told.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import test from "node:test";
import ts from "typescript";
import { sar, weekRange } from "../src/lib/fmt.ts";
import { publicReason } from "../src/lib/reasons.ts";

const source = (file) => JSON.parse(fs.readFileSync((process.env.SBO_DATA ?? "../data") + "/" + file, "utf8"));

const read = (file) => fs.readFileSync("dist/" + file, "utf8");
const site = "https://sbo.moandthemonkeys.com";
const langs = ["en", "ar"];
const pages = ["index.html", ...langs.flatMap((l) => fs.globSync(l + "/**/index.html", { cwd: "dist" }))];
const titleFiles = ["sbo.json", "README.txt", "entries.csv", "films.csv"];
const sbo = JSON.parse(read("data/sbo.json"));
const weeks = new Set(sbo.reports.map((r) => r.end_date));
/** A week with no report is not for a search engine. */
const excluded = (file) => {
  const end = file.match(/\/week\/([^/]+)\//)?.[1];
  return !!end && !weeks.has(end);
};

test("reports.csv licenses only the market figures", () => {
  const text = read("data/reports.csv");
  assert.doesNotMatch(text, /elcinema|non-commercial|غير (ال)?تجاري/i);
  const [header, ...rows] = text.trimEnd().split("\r\n");
  assert.ok(header.endsWith(",figures_licence"));
  assert.equal(rows.length, sbo.reports.length);
  for (const row of rows) assert.ok(row.endsWith(",CC BY 4.0"));
});

for (const file of titleFiles)
  test(file + " credits elCinema and separates title and figure terms", () => {
    const text = read("data/" + file);
    for (const word of ["elCinema.com", "CC BY 4.0", "non-commercial"]) assert.ok(text.includes(word), word);
    assert.ok(/غير (ال)?تجاري/.test(text));
  });

const redirects = new Map(
  read("_redirects")
    .split("\n")
    .filter((line) => line.startsWith("/"))
    .map((line) => line.split(" ").slice(0, 2)),
);
const built = new Set(
  fs
    .globSync("dist/**/*", { withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.slice("dist".length)),
);
/** Whether the host has something at an address of ours. */
const answers = (address) => built.has(address) || built.has(`${address}index.html`);

test("every link, picture and share card of every page is there, and so is the place on the page a link names", () => {
  const ids = new Map(),
    dead = new Set();
  const has = (page, id) => (ids.get(page) ?? ids.set(page, new Set(Array.from(read(page).matchAll(/ id="([^"]+)"/g), (m) => m[1]))).get(page)).has(id);
  for (const file of [...pages, "404.html"])
    for (const [, href] of read(file).matchAll(/ (?:(?:href|src|data-src)="(?=[/?#])|(?:href|content)="(?=https:\/\/sbo\.moandthemonkeys\.com))([^"]+)"/g)) {
      const { pathname, hash } = new URL(href, `${site}/${file.replace(/index\.html$/, "")}`);
      if (!answers(pathname) || (hash && !has(built.has(pathname) ? pathname.slice(1) : `${pathname.slice(1)}index.html`, hash.slice(1))))
        dead.add(`${href} on ${file}`);
    }
  assert.deepEqual([...dead], []);
});

test("the addresses of pages folded away lead on, with or without their last slash, and to a page that is there", () => {
  for (const lang of langs)
    for (const [from, to] of [
      ["data", "faq/"],
      ["weeks", ""],
      ["films/all", "films/"],
    ])
      for (const slash of ["", "/"]) assert.equal(redirects.get(`/${lang}/${from}${slash}`), `/${lang}/${to}`);
  for (const [from, to] of redirects) assert.ok(answers(to) && !answers(from), `${from} to ${to}`);
});

test("a percentage in an Arabic page is held together, so its sign stays on its right", () => {
  for (const file of pages.filter((p) => p.startsWith("ar/"))) {
    const loose = read(file)
      .split(/<body[^>]*>/)[1]
      .replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]+>/g, " ")
      .match(/(?<![\u2066\d.<])[\d.]+%(?!\u2069)|\d%(?!\u2069)/);
    assert.equal(loose, null, file);
  }
});

test("the host is told to run no script but the site's own and Cloudflare's visit counter, and to keep only what never changes", () => {
  const [, everywhere] = read("_headers").match(/^\/\*\n((?: {2}.+\n)+)/m),
    policy = everywhere.match(/Content-Security-Policy: (.+)/)[1].split("; ");
  for (const line of ["X-Content-Type-Options: nosniff", "X-Frame-Options: DENY", "Referrer-Policy: strict-origin-when-cross-origin"])
    assert.ok(everywhere.includes(line), line);
  for (const rule of ["frame-ancestors 'none'", "img-src 'self' data: https://image.tmdb.org"]) assert.ok(policy.includes(rule), rule);
  const allowed = policy
    .find((rule) => rule.startsWith("script-src "))
    .split(" ")
    .slice(1);
  for (const source of allowed) assert.match(source, /^('self'|'sha256-[\w+/]+='|https:\/\/static\.cloudflareinsights\.com)$/);
  const scripts = new Set([...pages, "404.html"].flatMap((file) => Array.from(read(file).matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), (m) => m[1])).filter(Boolean));
  for (const script of scripts) assert.ok(allowed.includes(`'sha256-${crypto.createHash("sha256").update(script).digest("base64")}'`), script.slice(0, 80));
  const kept = Array.from(read("_headers").matchAll(/^(\/\S*)\n {2}Cache-Control: (.+)$/gm), (m) => [m[1], m[2]]);
  assert.deepEqual(
    kept.filter(([, how]) => how !== "no-cache"),
    [["/_astro/*", "public, max-age=31536000, immutable"]],
  );
  for (const path of ["/", "/en/*", "/ar/*", "/data/*"])
    assert.ok(
      kept.some(([at]) => at === path),
      path,
    );
});

test("only films with an elCinema title decision carry the credit", () => {
  const { title_sources } = source("decisions.json");
  const films = source("films.json");
  const keys = Object.keys(title_sources).filter((k) => /^https?:\/\/(www\.)?elcinema\.com\//i.test(title_sources[k].source));
  // A film seen only in a draft report is left out of the public build, so it carries no credit there.
  const shown = new Set(sbo.films.map((f) => f.id));
  const expected = Object.keys(films).filter((id) => shown.has(id) && films[id].keys.some((k) => keys.includes(k)));
  const credited = sbo.films.filter((f) => f.title_latin_credit);
  assert.deepEqual(credited.map((f) => f.id).sort(), expected.sort());
  for (const film of credited) assert.match(film.title_latin_credit, /elCinema\.com.*non-commercial.*غير تجاري/);
});

// Scan inline code without comments, keeping strings (including URLs) and script attributes in scope.
function withoutComments(html) {
  return html.replace(/(<script\b[^>]*>)([\s\S]*?)<\/script>/gi, (_, tag, code) => {
    const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, code);
    const tokens = [];
    while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) tokens.push(scanner.getTokenText());
    return tag + tokens.join(" ") + "</script>";
  });
}

test("public HTML and downloads keep internal names private", () => {
  const internal = /\b(grok|gemini|claude|codex|gpt|opus|fable|astra|readers?|auditors?|blind audit|the agent checked)\b|قرّاء|قارئ/i;
  const files = [...pages, "404.html", ...titleFiles.concat("reports.csv", "bench.json").map((f) => "data/" + f)];
  assert.deepEqual(
    files.filter((file) => {
      const text = read(file);
      return internal.test(text) && (!file.endsWith(".html") || internal.test(withoutComments(text)));
    }),
    [],
  );
});

const generic = new Set([...publicReason(""), ...publicReason("", true)]);
function checkReason({ note, note_ar }, key) {
  assert.match(note, /[a-z]/i, key);
  assert.match(note_ar, /[ء-ي]/, key);
  assert.ok(!generic.has(note) && !generic.has(note_ar), key);
}

test("every accepted check has a specific bilingual explanation, in the CSV too", () => {
  const entries = read("data/entries.csv").split("\r\n");
  for (const r of sbo.reports) {
    const checks = source("reports/" + r.end_date + ".json").checks.filter((c) => c.status === "accepted");
    const key = ({ rule, path }) => [r.end_date, rule, path].join("/");
    assert.deepEqual(r.accepted.map(key), checks.map(key));
    for (const check of r.accepted) {
      checkReason(check, key(check));
      const row = check.rule.startsWith("price_") && /entries\/(\d+)/.exec(check.path)?.[1];
      const line = row && entries.find((one) => one.startsWith(`${r.end_date},${row},`));
      if (row) assert.ok(line.includes(check.note.replaceAll('"', '""')), `${key(check)} in entries.csv`);
    }
  }
});

test("the public report keeps the evidence and reasons without raw audit or reader records", () => {
  for (const r of sbo.reports) {
    assert.ok(!("audited" in r || "reads" in r || "checks" in r), r.end_date);
    const original = source("reports/" + r.end_date + ".json");
    for (const [i, row] of [r, ...r.entries].entries()) {
      const raw = i ? original.entries[i - 1] : original;
      for (const [key, field] of Object.entries(raw)) {
        if (!field?.chosen) continue;
        const value = row[key];
        assert.ok(!("readings" in value));
        for (const prop of ["value", "printed", "precision", "chosen", "status", "set"]) assert.deepEqual(value[prop], field[prop]);
        if (field.status === "reviewed" || field.note) {
          checkReason(value, [r.end_date, i, key].join("/"));
          assert.notEqual(value.note, field.note);
        }
      }
    }
  }
});

test("localized pages credit the publisher and link the source code in the footer, and leave poster credits to the FAQ", () => {
  for (const file of pages.filter((p) => p !== "index.html")) {
    const html = read(file),
      lang = file.split("/")[0];
    const footer = html.match(/<footer>([\s\S]*?)<\/footer>/)?.[1];
    assert.ok(footer, file);
    assert.match(footer, /Mo and the Monkeys/, file);
    assert.ok(footer.includes('href="mailto:moandthemonkeys@gmail.com"'), file);
    assert.ok(footer.includes('href="https://github.com/MoAndTheMonkeys/saudi-box-office"'), file); // the AGPL asks for it
    assert.ok(footer.includes(`href="/${lang}/faq/"`), file);
    assert.doesNotMatch(footer, /TMDB|elCinema|السينما\.كوم|Commission|هيئة الأفلام|open source|مفتوح المصدر/i, file);
  }
});

test("the bare address names the site in both languages, the newest week and its figure, and has a share card of its own", () => {
  const root = read("index.html"),
    og = (key) => root.match(new RegExp(`<meta property="og:${key}" content="([^"]+)"`))?.[1],
    body = root.split(/<body[^>]*>/)[1];
  assert.deepEqual([og("type"), og("url"), og("image")], ["website", site + "/", site + "/cards/home.png"]);
  assert.ok(og("description").includes("Saudi Film Commission") && og("description").includes("هيئة الأفلام"));
  assert.equal(root.match(/<h1\b/g)?.length, 1);
  for (const words of ["Saudi Box Office", "شباك التذاكر السعودي", 'href="/en/"', 'href="/ar/"']) assert.ok(body.includes(words), words);
  const { end_date, revenue } = sbo.reports.at(-1);
  for (const lang of langs)
    for (const words of [weekRange(end_date, lang), sar(revenue.value, lang, revenue.precision)]) assert.ok(body.includes(words), words);
  // the Commission is named in the FAQ and beside each figure, not in a line of its own
  assert.ok(!body.includes("Saudi Film Commission") && !body.includes("هيئة الأفلام"));
  assert.notEqual(Buffer.compare(fs.readFileSync("dist/cards/home.png"), fs.readFileSync("dist/cards/ar.png")), 0);
});

test("the FAQ gives the credits its sources ask for, in both languages", () => {
  for (const lang of langs) {
    const faq = read(lang + "/faq/index.html");
    for (const words of [
      "elCinema.com",
      "CC BY 4.0",
      'src="/tmdb.svg"',
      "moandthemonkeys@gmail.com",
      ...["reports.csv", "entries.csv", "films.csv", "sbo.json", "README.txt"].map((f) => `href="/data/${f}"`),
    ])
      assert.ok(faq.includes(words), `${lang}: ${words}`);
  }
  for (const [lang, name] of [
    ["en", "elCinema.com"],
    ["ar", "السينما.كوم"],
  ])
    assert.ok(
      read(lang + "/faq/index.html")
        .split(' id="posters"')[1]
        .split(' id="privacy"')[0]
        .includes(name),
      `${lang}: ${name} for its posters`,
    );
  assert.ok(read("en/faq/index.html").includes("This website uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB."));
  assert.match(read("ar/faq/index.html"), /يستخدم هذا الموقع TMDB وواجهاته البرمجية، لكنه غير معتمد أو مصدّق أو موافق عليه من TMDB/);
});

test("only homes have a language-neutral landing page", () => {
  for (const file of pages) {
    const target = read(file).match(/hreflang="x-default" href="([^"]+)"/)?.[1];
    assert.equal(target, /^(?:(ar|en)\/)?index.html$/.test(file) ? site + "/" : undefined, file);
  }
});

test("a week with no report has its page, and it alone is kept from search engines", () => {
  const dates = source("weeks.json").filter((w) => w.end_date <= sbo.reports.at(-1).end_date && !weeks.has(w.end_date));
  for (const lang of langs) for (const w of dates) assert.ok(pages.includes(lang + "/week/" + w.end_date + "/index.html"));
  for (const file of pages) assert.equal(/<meta name="robots" content="noindex/.test(read(file)), excluded(file), file);
});

test("robots points to the sitemap of every indexable page exactly once", () => {
  assert.ok(
    read("robots.txt")
      .split(/\r?\n/)
      .includes("Sitemap: " + site + "/sitemap.xml"),
  );
  const expected = pages.filter((p) => !excluded(p)).map((p) => site + "/" + p.replace(/index.html$/, ""));
  const actual = Array.from(read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
  assert.equal(actual.length, 1 + 2 * (7 + weeks.size + sbo.films.length));
  assert.deepEqual(actual.sort(), expected.sort());
});

test("every page links the tab icons by addresses that change with the icon", () => {
  // Chrome keeps a site's icon by its address and showed the old one after the logo changed (12 Dec 2026)
  const hash = (file) =>
    crypto
      .createHash("sha1")
      .update(fs.readFileSync("public/" + file))
      .digest("hex")
      .slice(0, 8);
  const wanted = [
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    `<link rel="icon" href="/favicon.svg?v=${hash("favicon.svg")}" type="image/svg+xml">`,
    `<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=${hash("apple-touch-icon.png")}">`,
  ];
  for (const file of [...pages, "404.html"]) for (const tag of wanted) assert.ok(read(file).includes(tag), `${file} lacks ${tag}`);
  for (const file of ["favicon.ico", "favicon.svg", "apple-touch-icon.png"]) assert.ok(fs.existsSync("dist/" + file), file);
});

test("the film CSV identifies lower bounds and carries every disputed final total", () => {
  const [header, ...lines] = read("data/films.csv").trimEnd().split("\r\n");
  assert.ok(header.endsWith(",totals_are_lower_bounds,total_revenue_warning,total_tickets_warning"));
  const rows = new Map(lines.map((line) => [line.split(",")[1], line]));
  const latest = sbo.reports.at(-1).end_date;
  for (const film of sbo.films)
    for (const run of film.runs) {
      const report = sbo.reports.find((r) => r.end_date === run.last);
      const e = report.entries.find((entry) => entry.run_id === run.id);
      const warnings = ["cum_revenue", "cum_tickets"].map((key) =>
        sbo.unverified
          .filter((u) => u.report === run.last && u.path === `entries/${e.rank}/${key}`)
          .map((u) => u.reason)
          .concat(e[key].status === "reviewed" ? [e[key].note] : [])
          .join(" | "),
      );
      const quote = (text) => (/[",\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text);
      assert.ok(rows.get(run.id).endsWith([run.last < latest, ...warnings.map(quote)].join(",")), run.id);
    }
});
