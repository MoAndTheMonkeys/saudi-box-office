// What the pages and the browser modules draw with, on states the real data is not in: node --test tests/draw.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { apart, Plot, runsOf } from "../src/lib/charts.ts";
import { addDays } from "../src/lib/fmt.ts";
import { deltaHtml, markHtml } from "../src/lib/markup.ts";
import { ROOM, yearChart, type Name } from "../src/lib/yearChart.ts";

test("a missing week is dashed across, and a week with no neighbour is a dot", () => {
  assert.deepEqual(runsOf([1, null, null, 2, 3, null]), [[1], [2, 3]]);
  const drawn = new Plot(100, 10, "en").line([[0, 1], null, [20, 2], [30, 3]], "now").svg();
  assert.match(drawn, /<circle class="now" cx="0.0"/);
  assert.match(drawn, /class="ln gap now" d="M0.0 1.0L20.0 2.0"/);
  assert.match(drawn, /class="ln now" d="M20.0 2.0L30.0 3.0"/);
});

test("Arabic mirrors every shape and swaps a label's anchor", () => {
  const drawn = new Plot(100, 10, "ar").rect(10, 0, 20, 5, "", "#338ced").text(10, 5, "أسبوع").svg("سوق");
  assert.match(drawn, /<rect x="70.0"[^>]*style="--c:#338ced"/); // a colour set as an attribute would lose to the styles
  assert.match(drawn, /<text x="90.0"[^>]*text-anchor="end"/);
  assert.match(drawn, /role="img" aria-label="سوق"/);
});

test("labels move apart, stay in order and end above the bottom", () => {
  assert.deepEqual(apart([50, 52, 10], 14, 100), [50, 64, 10]);
  assert.deepEqual(apart([98, 99], 14, 100), [86, 100]);
});

test("a mark and a change write a printed text as text, never as markup", () => {
  assert.match(
    markHtml({ tone: "amber", path: "revenue", head: 'Printed "<b>"', lines: ["a & b"] }, "why1"),
    /aria-label="Printed &quot;&lt;b>&quot;".*a &amp; b/,
  );
  assert.match(deltaHtml({ kind: "up", pct: 12 }, "en", "why1"), /<span class="dlt up">.*Up .*12%<\/span>/);
  assert.match(
    deltaHtml({ kind: "unclear", pct: null }, "en", "why1", "vs last week"),
    /<button[^>]*popovertarget="why1" aria-label="Change unclear vs last week"/,
  );
});

const folder = new URL("reports/", new URL(`${process.env.SBO_DATA ?? "../data"}/`, `file://${process.cwd()}/`));
const revenue = new Map(
  fs
    .readdirSync(folder)
    .map((file) => JSON.parse(fs.readFileSync(new URL(file, folder), "utf8")) as { end_date: string; revenue: { value: number } })
    .map((r) => [r.end_date, r.revenue.value]),
);
/** The names Years.astro draws on Trends when `newest` is the last week reported, on a phone in Arabic, its tightest case. */
function years(newest: string) {
  const year = newest.slice(0, 4),
    weeks = Array.from({ length: 120 }, (_, i) => addDays(newest, 7 * (i - 60))).filter((end) => end.startsWith(year));
  const lines = [728, 364, 0]
    .map((back) => ({ cls: "", values: weeks.map((week) => addDays(week, -back)).map((week) => (week > newest ? null : (revenue.get(week) ?? null))) }))
    .filter(({ values }) => values.some((v) => v !== null));
  const names = [
    ...lines
      .map(({ values }, line): Name => ({ line, at: values.indexOf(Math.max(...values.map((v) => v ?? 0))), width: 74, height: 34 }))
      .filter(({ line }) => lines[line].values.filter((v) => v !== null).length > 12),
    ...lines.map(({ values }, line): Name => ({ line, at: values.findLastIndex((v) => v !== null), width: 32, height: 18 })),
  ];
  return { names, ...yearChart(lines, names, [240, 210], "ar", "") };
}

test("on the chart of years no two names meet and none leaves its room, whatever week is the newest", () => {
  for (const newest of [...revenue.keys()].filter((_, i, all) => i % 7 === 0 || i === all.length - 1)) {
    const { names, placed } = years(newest);
    const boxes = placed.map(({ left, top, dx, dy }, i) => ({ x: (left / 100) * 240 + dx, y: (top / 100) * 210 + dy, w: names[i].width, h: names[i].height }));
    for (const [i, a] of boxes.entries()) {
      assert.ok(a.x >= 0 && a.x + a.w <= 240 + ROOM.past && a.y >= -ROOM.over && a.y + a.h <= 210, `${newest}: name ${i} is outside`);
      for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${newest}: two names meet`);
    }
  }
});
