// The host's worker: it counts what a page reports and nothing else, and keeps nothing that identifies a reader.
import assert from "node:assert/strict";
import { test } from "node:test";
import worker, { point } from "../src/worker.ts";

const HOST = "https://site.test";
const told = (body: unknown, headers: Record<string, string> = {}, method = "POST") =>
  new Request(`${HOST}/act`, { method, headers: { Origin: HOST, "User-Agent": "iPhone Mobile", "CF-Connecting-IP": "203.0.113.9", ...headers }, body: method === "POST" ? JSON.stringify(body) : undefined });
const COMPARE = { name: "compare", detail: "film-a", lang: "ar" };

test("an action is counted by its name, detail, language, country and kind of device only", async () => {
  const request = Object.assign(told(COMPARE), { cf: { country: "SA", city: "Riyadh" } });
  assert.deepEqual(await point(request), { indexes: ["compare"], blobs: ["compare", "film-a", "ar", "SA", "phone"] });
});

test("another site, another name, a long report and a plain visit count nothing", async () => {
  for (const request of [told(COMPARE, { Origin: "https://other.test" }), told({ ...COMPARE, name: "anything" }), told({ ...COMPARE, detail: "x".repeat(400) }), told({ ...COMPARE, lang: "fr" }), told(null), told(COMPARE, {}, "GET")])
    assert.equal(await point(request), null);
});

test("every other address is answered by the site's files", async () => {
  const written: unknown[] = [];
  const env = { ASSETS: { fetch: () => Promise.resolve(new Response("page")) }, ACTIONS: { writeDataPoint: (p: unknown) => { written.push(p); } } };
  assert.equal(await (await worker.fetch(new Request(`${HOST}/en/`), env)).text(), "page");
  assert.equal((await worker.fetch(told(COMPARE), env)).status, 204);
  assert.equal(written.length, 1);
});
