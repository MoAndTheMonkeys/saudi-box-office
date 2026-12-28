// What Compare may claim from printed figures, on runs the reports do not hold: `node --test tests/compare.test.ts`.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { compare, SHAPE, SO_FAR } from "../src/client/compare/keys.ts";
import { absence, floorChange, gap, sharedWeek, unpack, verdict, type Packed } from "../src/client/compare/run.ts";
import { add, judge, listLink, NEW, readView, remove, writeView } from "../src/client/compare/view.ts";
import { addDays, change, over } from "../src/lib/fmt.ts";
import { measures, type Measure } from "../src/lib/measures.ts";

const FIRST = "2026-01-03",
  K = 100,
  M = 100_000; // figures are printed to the nearest 100 or 100,000
/** A bench of runs, each a list of [report number, week of run, revenue, total?]; `silent` are the reports missing. */
function bench(runs: Record<string, [report: number, week: number, revenue: number, total?: number][]>, { reports = 8, silent = [] as number[] } = {}) {
  const end = (n: number) => addDays(FIRST, 7 * n);
  const packed: Packed = {
    through: end(reports - 1),
    weeks: Array.from({ length: reports }, (_, n) => [end(n), silent.includes(n) ? null : [50e6, M]]),
    runs: Object.entries(runs).map(([id, rows]) => ({
      id,
      film: id,
      en: id,
      ar: null,
      country: null,
      rows: rows.map(([n, week, revenue, total = revenue]) => [
        end(n),
        week,
        1,
        [
          [revenue, revenue < 1e6 ? K : M],
          [revenue / 50, K],
          [total, M],
          [total / 50, K],
        ],
      ]),
    })),
  };
  const b = unpack(packed);
  return { b, runs: [...b.runs.values()] };
}

test("a comparison opens on the latest week that every film has, else on the judged film's latest", () => {
  const {
    runs: [long, short, late],
  } = bench({
    long: [
      [0, 1, 5e6],
      [1, 2, 9e6],
      [2, 3, 4e6],
    ],
    short: [
      [1, 1, 2e6],
      [2, 2, 1e6],
    ],
    late: [[3, 4, 1e6]],
  });
  assert.equal(sharedWeek([long, short]), 2);
  assert.equal(sharedWeek([long, late]), 3);
});

test("a run is said to leave the top 10 only when the next report is there without it", () => {
  const rows: [number, number, number][] = [
    [1, 2, 5e6],
    [2, 3, 3e6],
  ];
  const why = (silent: number[], week: number) => {
    const {
      b,
      runs: [run],
    } = bench({ run: rows }, { silent });
    return absence(b, run, week);
  };
  assert.deepEqual(why([], 5), { why: "left", week: 3 });
  assert.deepEqual(why([3], 5), { why: "unreported", week: 3 });
  assert.deepEqual(why([], 1), { why: "late", week: 2 });
  const {
    b,
    runs: [now],
  } = bench({ now: [[7, 1, 5e6]] });
  assert.equal(absence(b, now, 2).why, "ahead");
});

test("a week inside a run with no figure is outside the top 10, or has no report", () => {
  const rows: [number, number, number][] = [
    [0, 1, 5e6],
    [2, 3, 3e6],
  ];
  for (const [silent, why] of [
    [[], "outside"],
    [[1], "gap"],
  ] as const) {
    const {
      b,
      runs: [run],
    } = bench({ run: rows }, { silent: [...silent] });
    assert.equal(absence(b, run, 2).why, why);
  }
});

test("a film leads or trails only by more than the rounding, and equal rounded figures are not level", () => {
  const says = (mine: number, theirs: number) => {
    const { runs } = bench({ mine: [[0, 1, mine]], theirs: [[0, 1, theirs]] });
    return verdict(runs, 1, "week_revenue");
  };
  assert.equal(says(9e6, 7e6).is, "leads");
  assert.equal(says(7e6, 9e6).is, "trails");
  assert.equal(says(9e6, 9.1e6).is, "close");
  assert.equal(says(9e6, 9e6).is, "close");
  const { runs } = bench({ a: [[0, 1, 9e6]], b: [[0, 1, 5e6]], c: [[0, 1, 7e6]], d: [[0, 2, 99e6]] });
  const v = verdict(runs, 1, "week_revenue");
  assert.equal("rival" in v && v.rival.run.id, "c", "the nearest of the films behind, and none that has no figure that week");
  assert.equal(verdict(runs, 2, "week_revenue").is, "absent");
  assert.equal(verdict([runs[0]], 1, "week_revenue").is, "alone");
});

test("a gap is told to the coarser of the two roundings", () => {
  assert.deepEqual(gap({ value: 2_300_000, precision: M }, { value: 718_400, precision: K }), { value: 1_600_000, precision: M, under: false });
  assert.deepEqual(gap({ value: 718_440, precision: 10 }, { value: 718_400, precision: K }), { value: K, precision: K, under: true });
});

test("a figure made of two lies between the lowest and the highest that the rounding of both allows", () => {
  const ratio = over({ value: 100, precision: 10 }, { value: 200, precision: 50 });
  assert.deepEqual(ratio, { value: 0.5, low: 90 / 250, high: 110 / 150 });
  assert.equal(over({ value: 100, precision: 0 }, { value: 50, precision: 50 }).high, Infinity);
  assert.equal(over({ value: 5, precision: 10 }, { value: 50, precision: 0 }).low, 0);
  // 53% may be 64.9% but is no less than 43.4%: beside 65% it is lower, which one symmetric rounding would deny
  assert.deepEqual(change({ value: 0.53, low: 0.434, high: 0.649 }, { value: 0.65, low: 0.6495, high: 0.6505 }), { kind: "down", pct: null });
  assert.equal(change({ value: 0.53, low: 0.434, high: 0.651 }, { value: 0.65, low: 0.6495, high: 0.6505 }).kind, "unclear");
});

test("a peak share lies between the highest low and the highest high of all the weeks of the run", () => {
  // week 2 is best at 10M of 50M; week 1, printed to the nearest 5M, may have been better
  const b = unpack({
    through: "2026-01-10",
    weeks: [
      ["2026-01-03", [50e6, 0]],
      ["2026-01-10", [50e6, 0]],
    ],
    runs: [
      {
        id: "a",
        film: "a",
        en: "a",
        ar: null,
        country: null,
        rows: [
          [
            "2026-01-03",
            1,
            1,
            [
              [8e6, 5e6],
              [1, 0],
              [8e6, 0],
              [1, 0],
            ],
          ],
          [
            "2026-01-10",
            2,
            1,
            [
              [10e6, 1e6],
              [1, 0],
              [18e6, 0],
              [2, 0],
            ],
          ],
        ],
      },
    ],
  });
  const { value, low, high } = measures(b.runs.get("a")!, b).share;
  assert.deepEqual([value, low, high], [0.2, 0.18, 0.26]);
});

test("between two floors no change is claimed, and beside one floor only a direction it cannot turn", () => {
  assert.deepEqual(floorChange(8, false, 4, false), { kind: "up", pct: 100 });
  assert.equal(floorChange(8, true, 4, true), null);
  assert.deepEqual(floorChange(8, true, 4, false), { kind: "up", pct: null, floor: true });
  assert.equal(floorChange(8, false, 4, true), null);
  assert.deepEqual(floorChange(4, false, 8, true), { kind: "down", pct: null, floor: true });
});

test("no leader and no change in what was reported so far while a film still shows; none between two totals ever", () => {
  const rows: [number, number, number, number][] = [
    [0, 1, 5e6, 5e6],
    [1, 2, 9e6, 14e6],
  ];
  const over_ = bench({ a: rows, b: [[2, 1, 2e6, 2e6]] }),
    live = bench({ a: rows, b: [[7, 1, 2e6, 2e6]] });
  const [total, , weeks] = SO_FAR,
    cells = ({ b, runs }: typeof live, key = total) => compare(key, runs, b).map((c) => c && [c.leads, c.change?.kind]);
  assert.deepEqual(cells(live), [
    [false, undefined],
    [false, undefined],
  ]);
  assert.deepEqual(cells(live, weeks), [
    [false, undefined],
    [false, undefined],
  ]);
  assert.deepEqual(cells(over_), [
    [true, undefined],
    [false, undefined],
  ]);
  assert.deepEqual(cells(over_, weeks), [
    [true, undefined],
    [false, "down"],
  ]);
  assert.deepEqual(
    cells(live, SHAPE[0]),
    [
      [true, undefined],
      [false, "down"],
    ],
    "the shape of a run is compared at any age",
  );
});

test("films that print the same lead together, a missing figure leads nothing, and one figure alone has no leader", () => {
  const { b, runs } = bench({ a: [[0, 1, 5_010_000]], b: [[0, 1, 5_020_000]], c: [[0, 3, 1e6]] });
  assert.deepEqual(
    compare(SHAPE[0], runs, b).map((c) => c?.leads),
    [true, true, undefined],
  );
  assert.deepEqual(
    compare(SHAPE[0], [runs[0], runs[2]], b).map((c) => c?.leads),
    [false, undefined],
  );
});

test("a hold needs weeks 2 and 3 in reports one week apart", () => {
  const {
    b,
    runs: [near, far],
  } = bench({
    near: [
      [0, 2, 8e6],
      [1, 3, 4e6],
    ],
    far: [
      [0, 2, 8e6],
      [2, 3, 4e6],
    ],
  });
  assert.equal(measures(near, b).hold?.value, 0.5);
  assert.equal(measures(far, b).hold, null);
});

test("a measure names the reports it rests on, the values whose marks it carries, and whether it is a floor", () => {
  const {
    b,
    runs: [gone, now],
  } = bench({
    gone: [
      [0, 1, 4e6],
      [1, 2, 8e6],
      [2, 3, 4e6],
    ],
    now: [[7, 1, 5e6]],
  });
  const m = measures(gone, b),
    rests = ({ from }: Measure) => from.map(([{ end, at }, fields]) => [end, ...fields.map((field) => at + field)]);
  const end = (n: number) => gone.rows[n].end,
    week = ["entries/1/week_revenue", "entries/1/weeks_in_release"];
  assert.deepEqual(rests(m.hold!), [
    [end(1), ...week],
    [end(2), ...week],
  ]);
  assert.deepEqual(rests(m.share), [
    [end(1), "entries/1/week_revenue"],
    [end(1), "revenue"],
  ]);
  assert.deepEqual(rests(m.rank), [[end(0)], [end(1)], [end(2)]]);
  assert.deepEqual([m.total.floor, m.weeks.floor, measures(now, b).total.floor], [true, undefined, false]);
  assert.equal(measures(now, b).w2, null);
});

test("an address opens its films, five at most and each once, and is written back as it was", () => {
  const known = (id: string) => /^[a-g]$/.test(id);
  for (const link of ["?f=a", "?f=a&vs=b%2Cc&m=tix&k=wk&w=3", "?f=a&vs=b"]) assert.equal(writeView(readView(link, known)), link);
  assert.deepEqual(readView("?f=gone&vs=b,b,c,d,e,f,g", known).films, ["b", "c", "d", "e", "f"]);
  assert.deepEqual(readView("?f=a&vs=&a=wk&c=line&w=x", known), { ...NEW, films: ["a"] });
});

test("a link to the films list that Compare held goes to that list with its search, order and filters", () => {
  assert.equal(listLink("?board=1&sort=hold&dir=asc&country=SA"), "sort=hold&dir=asc&country=SA");
  assert.equal(listLink("?year=2026"), "year=2026");
  assert.equal(listLink("?w=3"), null);
});

test("a new line-up is read at the latest week its films share, a new judged film at the same week, and none starts afresh", () => {
  const view = { films: ["a", "b", "c"], tickets: true, weekly: true, week: 4 };
  assert.deepEqual(judge(view, "c"), { ...view, films: ["c", "b", "a"] });
  assert.deepEqual(add(view, "d"), { ...view, films: ["a", "b", "c", "d"], week: null });
  assert.deepEqual(remove(view, "a"), { ...view, films: ["b", "c"], week: null });
  assert.deepEqual(remove({ ...view, films: ["a"] }, "a"), NEW);
});

const COLOURS = fs.readFileSync(new URL("../src/styles/base.css", import.meta.url), "utf8");
/** The colours of one colourway, by name. */
const colourway = (start: string) => {
  const block = COLOURS.slice(COLOURS.indexOf(start)).split("}")[0];
  return Object.fromEntries([...block.matchAll(/--([a-z0-9]+): (#[0-9a-f]{6})/g)].map(([, name, hex]) => [name, hex]));
};
const WAYS = { dark: colourway(":root {\n    color-scheme: dark"), medium: colourway(":root[data-theme=medium]"), bright: colourway(":root[data-theme=bright]") };
const linear = (h: string) =>
  [1, 3, 5].map((i) => {
    const s = parseInt(h.slice(i, i + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });

for (const [way, colours] of Object.entries(WAYS)) {
  test(`${way}: words can be read, and marks seen, on both grounds`, () => {
    const light = (name: string) => linear(colours[name]).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a: string, b: string) => {
      const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
      return (high + 0.05) / (low + 0.05);
    };
    for (const ground of ["bg", "lift"]) {
      for (const word of ["fg", "mut", "accent", "down"]) assert.ok(contrast(word, ground) >= 4.5, `${word} on ${ground}: ${contrast(word, ground)}`);
      for (const mark of ["grey", "market", "last", "earlier", "red", "amber", "us", "eg", "in", "jp", "c1", "c2", "c3", "c4"])
        assert.ok(contrast(mark, ground) >= 3, `${mark} on ${ground}: ${contrast(mark, ground)}`);
    }
    assert.ok(contrast("on", "accent") >= 4.5);
  });

  test(`${way}: the films' five colours, and the years' three, stay apart without red-green sight (M26)`, () => {
    // the two common kinds of colour blindness (Machado 2009), told apart in OKLab
    const SEE = {
      protan: [
        [0.152286, 1.052583, -0.204868],
        [0.114503, 0.786281, 0.099216],
        [-0.003882, -0.048116, 1.051998],
      ],
      deutan: [
        [0.367322, 0.860646, -0.227968],
        [0.280085, 0.672501, 0.047413],
        [-0.01182, 0.04294, 0.968881],
      ],
    };
    const lab = ([r, g, b]: number[]) => {
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
        m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
        s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
      return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808575766 * s,
      ];
    };
    for (const [kind, matrix] of Object.entries(SEE)) {
      for (const set of [["fg", "c1", "c2", "c3", "c4"], ["market", "last", "earlier"]]) {
        const seen = set.map((name) => linear(colours[name])).map((c) =>
        lab(
          matrix.map((row) =>
            Math.min(
              1,
              Math.max(
                0,
                row.reduce((a, k, i) => a + k * c[i], 0),
              ),
            ),
          ),
        ),
      );
      seen.forEach((a, i) =>
        seen.slice(i + 1).forEach((b, j) => assert.ok(100 * Math.hypot(...a.map((v, k) => v - b[k])) > 11, `${kind}: colour ${i} against ${i + 1 + j}`)),
      );
      }
    }
  });
}
