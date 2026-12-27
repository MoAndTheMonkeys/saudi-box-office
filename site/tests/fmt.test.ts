// The site's words, numbers and dates, on states the real data may not hold: `node --test tests/fmt.test.ts`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { change, count, day, fig, num, over, pct, rough, sar, share, sum, weekLabel, weekRange, wholePct } from "../src/lib/fmt.ts";
import { fold } from "../src/lib/search.ts";

type More = { status?: string; set?: string; value?: number | null };
/** A field as pipeline/sbo/report.py build_field() makes it: what each edition printed, the first of them chosen. */
const field = (printed: Record<string, string>, more: More = {}) => ({ value: 57, chosen: Object.keys(printed)[0], status: "confirmed", printed, ...more });

test("a count printed whole is exact, in any script and with any mark around it", () => {
  for (const text of ["57", "\u200f57", "57\u200e", "۵۷", "５７", "(57)", "#57"]) assert.deepEqual(fig(field({ s: text })), { value: 57, precision: 0 }, text);
  for (const text of ["1,234", "١٬٢٣٤"]) assert.deepEqual(fig(field({ s: text }, { value: 1234 })), { value: 1234, precision: 0 }, text);
  assert.deepEqual(fig(field({ s: "" }, { status: "reviewed", set: "57" })), { value: 57, precision: 0 }, "what a reviewer set stands for the print");
  assert.deepEqual(fig(field({ s1: "57", s2: "57 films" }, { status: "flagged" })), { value: 57, precision: 0 }, "another edition is only a witness");
  assert.deepEqual(fig(field({ s: "57 فيلم" }, { status: "flagged", value: null })), { value: null, precision: 0 }, "no value claims nothing");
});

test("a rounded figure with no precision stops the build: it may never pass as exact", () => {
  for (const text of ["4.4 مليون", "20.1M", "4.4"]) assert.throws(() => fig(field({ s: text })), /only a whole count is exact/, text);
  assert.throws(() => fig(field({ s: "57" }, { status: "reviewed", set: "4.4M" })), /only a whole count is exact/);
});

test("a figure keeps the digits it was printed with", () => {
  for (const [value, precision, en, ar] of [
    [20_100_000, 100_000, "20.1M", "20.1 مليون"],
    [3_000_000, 100_000, "3.0M", "3.0 مليون"],
    [1_250_000, 10_000, "1.25M", "1.25 مليون"],
    [389_500, 100, "389.5K", "389.5 ألف"],
    [999, 1, "999", "999"],
  ] as const)
    assert.deepEqual([num(value, "en", precision), num(value, "ar", precision)], [en, ar]);
  assert.deepEqual([sar(20_100_000, "en", 100_000), sar(20_100_000, "ar", 100_000)], ["SAR 20.1M", "20.1 مليون ريال"]);
});

test("an Arabic percentage is held together, so its sign stays on its right", () => {
  assert.deepEqual([pct(23, "en"), pct(23, "ar")], ["23%", "\u206623%\u2069"]);
});

test("a change claims a direction, and a percentage, only as far as the rounding allows", () => {
  const of = (now: number, before: number, precision = 0) => change({ value: now, precision }, { value: before, precision });
  assert.deepEqual(of(150, 100), { kind: "up", pct: 50 });
  assert.deepEqual(of(100, 100), { kind: "flat", pct: 0 }, "two exact counts can be level");
  assert.deepEqual(of(100, 100, 10), { kind: "unclear", pct: null }, "two rounded figures cannot");
  assert.deepEqual(of(110, 100, 10), { kind: "unclear", pct: null });
  assert.deepEqual(of(200, 100, 10), { kind: "up", pct: null }, "the direction is sure, the size is not");
  assert.deepEqual(of(5, 0), { kind: "unclear", pct: null }, "nothing is a share of nothing");
});

test("a fall that is not whole never reads 100%", () => {
  assert.deepEqual([99.4, 99.5, 99.8, 99.99, 100].map(wholePct), [99, 99.5, 99.8, 99.9, 100]);
});

test("a share prints its percentage only when the rounding cannot move it by more than a point", () => {
  assert.equal(share({ value: 18.2e6, precision: 1e5 }, { value: 21.2e6, precision: 1e5 }).pct, 46);
  assert.equal(share({ value: 3e6, precision: 1e6 }, { value: 3e6, precision: 1e6 }).pct, null);
  assert.equal(share({ value: 0, precision: 0 }, { value: 0, precision: 0 }).value, 0);
  assert.deepEqual(
    sum([
      { value: 2, precision: 1 },
      { value: 3, precision: 0.1 },
    ]),
    { value: 5, precision: 1.1 },
    "a sum is as rough as its parts together",
  );
});

test("a share is rough when its rounding could move it by more than a point", () => {
  const of = (precision: number) => rough(over({ value: 20e6, precision }, { value: 50e6, precision: 1e5 }));
  assert.deepEqual([of(1e5), of(5e5), of(1e6)], [false, false, true]);
});

test("Arabic counts bend with the number", () => {
  assert.deepEqual(
    [0, 1, 2, 5, 11, 100, 101, 103].map((n) => count(n, "film", "ar")),
    ["لا أفلام", "فيلم واحد", "فيلمان", "5 أفلام", "11 فيلمًا", "100 فيلم", "101 فيلم", "103 أفلام"],
  );
  assert.deepEqual(
    [0, 1, 2].map((n) => count(n, "week", "en")),
    ["0 weeks", "1 week", "2 weeks"],
  );
});

test("a report week is named by its days, across a month and a year", () => {
  assert.deepEqual(
    [weekRange("2026-11-21", "en"), weekRange("2026-10-03", "en"), weekRange("2026-01-03", "ar")],
    ["15–21 Nov 2026", "27 Sep – 3 Oct 2026", "28 ديسمبر – 3 يناير 2026"],
  );
  assert.deepEqual(
    [weekLabel({ month: "2026-11", ordinal: 3 }, "en"), weekLabel({ month: "2026-11", ordinal: 3 }, "ar")],
    ["Third Week of November", "الأسبوع الثالث من نوفمبر"],
  );
  assert.equal(day("2026-11-21", "en", true), "21 Nov 2026");
});

test("a search forgives what a phone's keyboard swaps: hamza, vowel signs, ة and ه, ى and ي, case and accents", () => {
  for (const [typed, title] of [
    ["احلام", "أحلام"],
    ["حدوته", "حدوتة"],
    ["مصطفي", "مصطفى"],
    ["عالماشي", "عالمَاشي"],
    ["pokemon", "Pokémon"],
    ["spider man", "SPIDER-MAN"],
  ])
    assert.equal(fold(typed), fold(title), title);
});
