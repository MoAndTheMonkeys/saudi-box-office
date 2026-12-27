// Which mark a value earns: what a red mark doubts and how a decision settled a value, on states the real data is not in.
// The fields are shaped as pipeline/sbo/report.py build_field() makes them: `node --test tests/decided.test.ts`.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { spread } from "../src/lib/checks.ts";
import { ENTRY, howDecided, settledIn } from "../src/lib/decided.ts";
import { doubt } from "../src/lib/why.ts";

/** Read `a` by one reader and `b` by the other; `set` and `note` are what a decision set and the reason it recorded. */
const field = (a: string, b: string, set?: string, note?: string, status = "reviewed") => ({
  value: set ?? a,
  status,
  set,
  note,
  chosen: "s",
  printed: { s: a },
  readings: { "s.a": a, "s.b": b },
});
/** Two editions, each read alike by its own readers but for `odd`, the Arabic edition's second reading. */
const editions = (chosen: "ar" | "en", ar: string, en: string, set: string, note: string, odd = ar) => ({
  value: set,
  status: "reviewed",
  set,
  chosen,
  printed: { ar, en },
  readings: { "ar.a": ar, "ar.b": odd, "en.a": en, "en.b": en },
  note,
});
const MISPRINT = "The reports before and after print weeks 7 and 9. Printed: 5";

test("how a decision settled a value: what the readers read, what is printed, and what its reason says", () => {
  for (const [what, value, how] of [
    ["no decision touched it", field("5", "5", undefined, undefined, "confirmed"), null],
    ["the readers differed, and it is one of the two", field("20.5M", "20.6M", "20.6M"), "chose"],
    ["the readers agreed, and it was kept", field("R18", "R18", "R18"), "confirmed"],
    ["the reason ends with the print: the Commission printed it otherwise", field("5", "5", "8", MISPRINT), "fixed"],
    ["the same where the readers differed and neither read it", field("5", "6", "8", MISPRINT), "fixed"],
    [
      "the reason names no print: both misread the card",
      field("R15", "R15", "R18", "Both readers read R15; the card prints R18, as the auditor read."),
      "misread",
    ],
    ["the print it names is not the one read", field("60", "60", "61", "Both readers read 60; the card prints 61. Printed: 61"), "misread"],
    ["the readers differed and both misread", field("5", "6", "8", "The card prints 8, as the auditor read."), "misread"],
    ["read as not printed, and the card has a badge", field("", "", "R18", "Both readers missed the badge."), "misread"],
    ["read as a badge, and the card has none", field("R15", "R15", "", "The card prints no rating."), "misread"],
    ["no rating, kept", field("", "", "", "A reader was unsure; the card prints no rating."), "confirmed"],
    ["a title in two languages is no difference between readers", editions("ar", "عنوان", "Title", "عنوان", ""), "confirmed"],
    [
      "editions that differ, the value from the one that prints it",
      editions("en", "4.4 مليون", "4.1M", "4.1M", "The Arabic card prints 4.4 مليون."),
      "confirmed",
    ],
    ["editions that differ, the value against the one it is read from", editions("ar", "5", "6", "6", MISPRINT), "fixed"],
    ["the same reason on the edition that prints the value names no misprint", editions("en", "5", "6", "6", MISPRINT), "confirmed"],
    ["one reader of its edition read it", editions("ar", "5", "6", "6", "The Arabic card prints 6.", "6"), "chose"],
    ["no reader of its edition read it", editions("ar", "5", "6", "6", "The Arabic card prints 6."), "misread"],
  ] as const)
    assert.equal(howDecided(value), how, what);
});

// pipeline/tests/test_decide.py holds `sbo decide set` to the same file, so the two keep one rule
test("only a reason that ends with exactly the print gives the amber mark", () => {
  const cases = JSON.parse(fs.readFileSync(new URL("misprint-reasons.json", import.meta.url), "utf8")) as {
    path: string;
    print: string;
    set: string;
    reasons: Record<string, "amber" | "misread" | "refused">;
  }[];
  for (const { path, print, set, reasons } of cases)
    for (const [note, gives] of Object.entries(reasons))
      assert.equal(howDecided(field(print, print, set, note)), gives === "amber" ? "fixed" : "misread", `${path}: ${JSON.stringify(note)}`);
});

test("a doubt about a ticket price is about both halves of it; any other is about one value", () => {
  const on = (kind: string, path: string) => spread([{ report: "2026-12-05", kind, path }]).map((c) => c.path);
  assert.deepEqual(on("price_week", "entries/3/week_revenue"), ["entries/3/week_revenue", "entries/3/week_tickets"]);
  assert.deepEqual(on("price_total", "entries/3/cum_revenue"), ["entries/3/cum_revenue", "entries/3/cum_tickets"]);
  assert.deepEqual(on("cum_band", "entries/3/cum_tickets"), ["entries/3/cum_tickets"]);
  assert.deepEqual(on("audit", "revenue"), ["revenue"]);
});

test("a red mark's heading says no more than all its checks do", () => {
  assert.deepEqual(
    [["price_week"], ["cum_band", "price_week"], ["audit", "cum_band"], ["a_new_check"]].map((kinds) => doubt(kinds, "en")),
    ["Unusual ticket price", "Does not add up", "Not verified", "Not verified"],
  );
});

test("what earns the grey ring: an accepted check on each value it doubted, and a value set to what is printed", () => {
  const read = field("1", "1", undefined, undefined, "confirmed");
  const settled = (checks: { rule: string; path: string; status: string; note?: string }[], third: Record<string, object> = {}) => {
    const entries = [1, 2, 3].map((rank) => ({ rank, ...Object.fromEntries(ENTRY.map((name) => [name, read])), ...(rank === 3 && third) }));
    return [
      ...settledIn({ end_date: "2026-12-05", checks, revenue: read, tickets: read, films_screened: read, entries } as unknown as Parameters<
        typeof settledIn
      >[0]),
    ].map(([path, all]) => [path, ...all.map((one) => one.how)]);
  };
  assert.deepEqual(settled([{ rule: "price_week", path: "entries/3/week_revenue", status: "accepted", note: "printed so" }]), [
    ["entries/3/week_revenue", "kept"],
    ["entries/3/week_tickets", "kept"],
  ]);
  assert.deepEqual(settled([{ rule: "price_week", path: "entries/3/week_revenue", status: "flagged" }]), [], "an open check settles nothing");
  assert.deepEqual(
    settled([], { rating: field("R15", "R15", "R18", "The card prints R18."), weeks_in_release: field("5", "5", "8", MISPRINT) }),
    [["entries/3/rating", "misread"]],
    "a misprint has the amber mark instead",
  );
});
