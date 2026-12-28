// What the pages and the browser modules draw with, on states the real data is not in: node --test tests/draw.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { apart, Plot, runsOf } from "../src/lib/charts.ts";
import { deltaHtml, markHtml } from "../src/lib/markup.ts";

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
