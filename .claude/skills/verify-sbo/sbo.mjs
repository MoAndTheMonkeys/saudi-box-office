#!/usr/bin/env node
// The one way to open SBO in a browser here (SKILL.md beside it): it serves this checkout's build and no other, and keeps
// every poster out of the pictures, because TMDB's terms keep its content away from models.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const USAGE = `node .claude/skills/verify-sbo/sbo.mjs <command> [options]
  build [--drafts]        build site/dist as the public gets it, or the private preview with draft weeks
  serve                   serve it on 127.0.0.1
  doctor                  is that server this checkout's, and its build made from the files as they are now?
  shot <path>...          each page as <name>.png and <name>.aria.yml; an error on a page fails the command
  journey [file.mjs]      walk.mjs beside this file, or one of your own in its shape; an error on a page fails it
  states                  every state of a page that data/ holds, with an address that shows it (no browser)
  stop                    stop the server that serve started
  --port 4341   for a browser: --engine chromium|webkit|firefox  --size 1280x900 | --device "iPhone 16"  --full (whole page)
  --theme dark|medium|bright (the colourway a reader picked)
  --axe (its findings are errors)  --no-js  --name <file stem>  --out <folder> (default evidence/verify/<today>)`;
const { values: opt, positionals: [command, ...rest] } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: "string", default: "4341" }, engine: { type: "string", default: "chromium" }, size: { type: "string", default: "1280x900" },
    device: { type: "string" }, theme: { type: "string" }, name: { type: "string" }, out: { type: "string" },
    full: { type: "boolean" }, axe: { type: "boolean" }, "no-js": { type: "boolean" }, drafts: { type: "boolean" },
  },
});

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "../../.."), SITE = path.join(ROOT, "site");
const RECORD = path.join(SITE, ".astro/verify-build.json"), SERVER = path.join(os.tmpdir(), `sbo-verify-${opt.port}.json`);
const base = `http://127.0.0.1:${opt.port}`, require = createRequire(path.join(SITE, "package.json")); // the site's own Playwright
const fail = (message) => { console.error(`sbo.mjs: ${message}`); process.exit(2); };
const run = (program, ...args) => execFileSync(program, args, { cwd: ROOT, encoding: "utf8" });
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null);

// ---- the build, and what it was made of
/** The content of every file that `paths` name. */
const digest = (paths) => Object.fromEntries(paths.map((file) => [file, path.join(ROOT, file)]).filter(([, full]) => fs.statSync(full, { throwIfNoEntry: false })?.isFile())
  .map(([file, full]) => [file, createHash("sha1").update(fs.readFileSync(full)).digest("hex")]));
const under = (folder) => digest(fs.globSync(`${folder}/**`, { cwd: ROOT }));
const sources = () => ({ ...digest(run("git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "site", "data", ":!site/tests").split("\0").filter(Boolean)), ...under("site/public/posters") });

function build() {
  const made = { commit: run("git", "rev-parse", "--short", "HEAD").trim(), kind: opt.drafts ? "private preview" : "public", from: sources() };
  const { SBO_PUBLIC, SBO_INCLUDE_DRAFTS, ...env } = process.env;
  fs.rmSync(RECORD, { force: true });
  execFileSync("pnpm", ["build"], { cwd: SITE, stdio: "inherit", env: { ...env, [opt.drafts ? "SBO_INCLUDE_DRAFTS" : "SBO_PUBLIC"]: "1" } });
  fs.writeFileSync(RECORD, JSON.stringify({ ...made, dist: under("site/dist") }));
  console.log(`built the ${made.kind} site from ${made.commit} and the files as they were`);
}

// ---- the server: serve records its process, and the other commands touch no other
/** The recorded server, when its process still serves this port. */
function server() {
  const state = readJson(SERVER);
  try { return state && run("ps", "-o", "args=", "-p", String(state.pid)).includes(`serve.mjs ${opt.port}`) ? state : null; } catch { return null; }
}
async function serve() {
  const log = SERVER.replace(".json", ".log"), out = fs.openSync(log, "w");
  const child = spawn(process.execPath, ["scripts/serve.mjs", opt.port], { cwd: SITE, detached: true, stdio: ["ignore", out, out] });
  const ended = new Promise((resolve) => child.once("exit", () => resolve(true)));
  for (;;) { // it prints its address once the port is its own, and ends when another program holds it
    if (await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, 100))])) fail(`port ${opt.port} is taken or site/dist is not built: ${/E[A-Z]{4,}[^\n]*/.exec(fs.readFileSync(log, "utf8"))?.[0] ?? log}`);
    if (fs.readFileSync(log, "utf8").includes(base)) break;
  }
  child.unref();
  fs.writeFileSync(SERVER, JSON.stringify({ pid: child.pid, root: ROOT }));
  console.log(`serving site/dist at ${base}/en/ (process ${child.pid})`);
}
function stop() {
  const state = server() ?? fail(`no server that serve started is running on port ${opt.port}`);
  if (state.root !== ROOT) fail(`the server on port ${opt.port} belongs to ${state.root}: stop it from there`);
  process.kill(state.pid);
  fs.rmSync(SERVER);
  console.log(`stopped process ${state.pid}`);
}
/** Why this port is not to be driven, or undefined. */
function foreign() {
  const state = server();
  if (!state) return `no server that serve started is running on port ${opt.port}`;
  if (state.root !== ROOT) return `the server on port ${opt.port} belongs to ${state.root}: serve on a port of your own`;
  if (!fs.existsSync(RECORD)) return "the build command did not make this site/dist: build";
}
/** The files that are not as the build read or wrote them, in words, or undefined. */
function stale() {
  const made = readJson(RECORD), was = { ...made.from, ...made.dist }, now = { ...sources(), ...under("site/dist") };
  const changed = Object.keys({ ...was, ...now }).filter((file) => was[file] !== now[file]);
  if (changed.length) return `${changed.length} files changed since the build (${changed.slice(0, 5).join(", ")}): build again`;
}
function doctor() {
  const wrong = [foreign() ?? stale()].filter(Boolean), { commit, kind } = readJson(RECORD) ?? {}, playwright = require("@playwright/test");
  const engines = ["chromium", "webkit", "firefox"].filter((engine) => fs.existsSync(playwright[engine].executablePath()));
  if (engines.length < 3) wrong.push(`only ${engines.join(", ") || "no browser"} installed: cd site && pnpm exec playwright install chromium webkit firefox`);
  console.log(wrong.map((line) => `FAIL ${line}`).join("\n") || `ok: ${base} serves the ${kind} build of ${commit}, through the week to ${readJson(path.join(SITE, "dist/data/sbo.json")).reports.at(-1).end_date}; ${engines.join(", ")} installed`);
  process.exitCode = wrong.length ? 1 : 0;
}

// ---- the browser
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"); // transparent: the title card under a poster shows
// Each engine's words for a load it dropped because its page moved on. Firefox tells a font's on the console, as a number.
const DROPPED = /ERR_ABORTED|Load request cancelled|NS_BINDING_ABORTED/, FONT_DROPPED = /download failed .* status=2152398850/;

/** Opens a browser for `steps` and closes it. Every page's errors are gathered; one that is left at the end fails the run. */
async function drive(steps) {
  const wrong = foreign(), old = wrong ? undefined : stale();
  if (wrong || (old && command === "journey")) fail(wrong ?? old);
  if (old) console.log(`note: ${old}`);
  const playwright = require("@playwright/test"), [width, height] = opt.size.split("x").map(Number);
  const { defaultBrowserType, ...view } = opt.device ? playwright.devices[opt.device] ?? fail(`Playwright knows no device "${opt.device}"`) : { viewport: { width, height } };
  if (opt.engine === "firefox") delete view.isMobile; // it has none
  if (opt.engine !== defaultBrowserType) delete view.userAgent;
  const folder = path.resolve(opt.out ?? path.join(ROOT, "evidence/verify", new Date().toISOString().slice(0, 10)));
  const browser = await (playwright[opt.engine] ?? fail(`no engine "${opt.engine}"`)).launch(), contexts = [], errors = [], missing = new Set(), loads = new Map();
  const note = (line) => errors.push(line);

  /** A page in a browser of its own: a returning reader's, unless `options` (Playwright's) give another storageState. */
  async function open(options = {}) {
    const seen = { cookies: [], origins: [{ origin: base, localStorage: [{ name: "sbo-tour", value: "seen" }, ...(opt.theme ? [{ name: "sbo-theme", value: opt.theme }] : [])] }] };
    const context = await browser.newContext({ ...view, colorScheme: "dark", storageState: seen, javaScriptEnabled: !opt["no-js"], ...options });
    contexts.push(context);
    context.setDefaultTimeout(30_000); // a shared box can be slow
    await context.route(/image\.tmdb\.org|\/posters\//, (route) => route.fulfill({ contentType: "image/gif", body: PIXEL }));
    await context.route((url) => /^https?:$/.test(url.protocol) && url.origin !== base && url.hostname !== "image.tmdb.org", (route) => { note(`outside request: ${route.request().url()}`); return route.abort(); });
    context.on("page", (page) => { // the loads of its document that have no answer yet; a new document leaves the last one's behind
      const going = new Set();
      loads.set(page, going);
      page.on("request", (request) => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) going.clear(); going.add(request); });
      page.on("response", (answer) => going.delete(answer.request()));
      page.on("requestfailed", (request) => going.delete(request));
    });
    context.on("weberror", (error) => note(`script error on ${error.page()?.url()}: ${error.error()}`));
    context.on("console", (message) => {
      const told = message.text().startsWith("Failed to load resource") || FONT_DROPPED.test(message.text()); // by the two events below, or no fault
      if (message.type() === "error" && !told) note(`console on ${message.page()?.url()}: ${message.text()}`);
    });
    context.on("response", (answer) => { if (answer.status() >= 400 && !missing.has(answer.url())) note(`http ${answer.status()}: ${answer.url()}`); });
    context.on("requestfailed", (request) => { if (!DROPPED.test(request.failure()?.errorText)) note(`failed ${request.url()}: ${request.failure()?.errorText}`); });
    return context.newPage();
  }
  /** Waits until the page has waited for nothing for half a second. (Playwright's "networkidle" never comes in WebKit on a page reached from Compare.) */
  async function settle(page) {
    const going = loads.get(page), late = Date.now() + 15_000;
    for (let calm = Date.now(); Date.now() - calm < 500; await new Promise((resolve) => setTimeout(resolve, 50))) {
      if (going.size) calm = Date.now();
      if (Date.now() > late) { for (const request of going) note(`no answer in 15 s: ${request.url()}`); going.clear(); return; }
    }
  }
  /** The page as a picture and as what a screen reader hears. */
  async function save(page, stem) {
    const file = path.join(folder, `${stem}-${opt.engine}-${opt.device?.replace(/\W+/g, "") ?? opt.size}`);
    await settle(page);
    fs.mkdirSync(folder, { recursive: true });
    await page.screenshot({ path: `${file}.png`, fullPage: opt.full });
    fs.writeFileSync(`${file}.aria.yml`, `# ${page.url()} · build ${readJson(RECORD).commit}\n${await page.locator("body").ariaSnapshot()}\n`);
    if (opt.axe) for (const { id, nodes } of (await new (require("@axe-core/playwright").default)({ page }).analyze()).violations) note(`axe ${id} on ${page.url()}: ${nodes.map((node) => node.target).join(" | ")}`);
    console.log(`${file}.png`);
  }
  try {
    await steps({ open, save, missing, expect: playwright.expect.configure({ timeout: 15_000 }) });
    for (const page of contexts.flatMap((context) => context.pages())) await settle(page); // what the last step set off
  } catch (error) {
    errors.push(error.message);
    for (const [i, page] of contexts.flatMap((context) => context.pages()).entries()) await save(page, `${opt.name ?? command}-failed${i}`).catch(() => {});
  } finally {
    await browser.close();
  }
  if (errors.length) { console.error(`FAILED, ${errors.length} errors:\n${errors.join("\n")}`); process.exitCode = 1; }
  else console.log("passed: no page logged an error");
}
const shot = () => drive(async ({ open, save }) => {
  if (!rest.length) throw new Error("shot needs a path, such as /en/");
  const page = await open();
  for (const address of rest) {
    await page.goto(base + address);
    await save(page, (rest.length === 1 && opt.name) || address.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "root");
  }
});
async function journey() {
  const file = path.resolve(rest[0] ?? path.join(HERE, "walk.mjs")), { default: steps } = await import(pathToFileURL(file));
  let taken = 0;
  await drive(({ open, save, missing, expect }) => steps({
    base, root: ROOT, open, expect,
    /** Saves the page's state, numbered in the order of the run. */
    snap: (page, label) => save(page, `${opt.name ?? path.basename(file, ".mjs")}-${String(++taken).padStart(2, "0")}-${label}`),
    /** An address that has to answer 404. */
    absent: (address) => missing.add(base + address),
  }));
}
async function states() {
  const { states: find } = await import("./walk.mjs");
  for (const [name, address] of Object.entries(find(ROOT))) console.log(`${name.padEnd(44)} ${address ?? "none today"}`);
}

const commands = { build, serve, doctor, shot, journey, states, stop };
await (commands[command] ?? (() => { console.log(USAGE); process.exitCode = 2; }))();
