// The small pictures that explain a word, on the FAQ: the site's own bars, lines and marks with sample
// figures in them.
import { columns, linear, Plot } from "./charts";
import { COUNTRY_COLOR } from "./colors";
import { num, type Lang } from "./fmt";
import { deltaHtml, markHtml } from "./markup";
import { amberMark, greyMark, redMark } from "./why";

const [W, H] = [132, 56];

/** Weeks as bars, `heights` out of 100 (null: a week with no report). One may be lit and carry a figure, `before` puts the
 *  gold line of a year earlier on each, `numbered` writes the week of the run under them. */
export function bars(lang: Lang, heights: (number | null)[], { lit = -1, figure = "", before = [] as number[], numbered = false, fill = "" } = {}) {
  const foot = numbered ? H - 14 : H, x = columns(heights.length, [0, W]), y = linear([0, 100], [foot, figure ? 14 : 2]), plot = new Plot(W, H, lang);
  heights.forEach((height, i) => {
    const { x: left, w, mid } = x(i), top = height === null ? foot - 9 : y(height);
    plot.rect(left, top, w, foot - top, height === null ? "none" : i === lit ? "now" : "", height === null ? "" : fill);
    if (before[i]) plot.rect(left - 1, y(before[i]), w + 2, 2, "last");
    if (i === lit && figure) plot.text(mid, top - 4, figure, "lbl", "middle");
    if (numbered) plot.text(mid, H - 2, String(i + 1), i === lit ? "lbl" : "", "middle");
  });
  return plot.svg();
}

/** Two runs from their own first week, read at the same week, in the colours Compare gives its films. */
export function pace(lang: Lang) {
  const x = linear([0, 5], [4, W - 4]), y = linear([0, 100], [H - 2, 2]), plot = new Plot(W, H, lang);
  const run = (values: number[], cls: string) => plot.line(values.map((v, i) => [x(i), y(v)]), cls).dot([x(2), y(values[2])], cls, 4);
  plot.stroke([x(2), 0], [x(2), H]);
  run([30, 62, 78, 88, 94, 97], "");
  run([18, 42, 58], "main");
  return plot.svg();
}

/** Two films ticked in the list, and the longer bar of the two. */
export function ticked(lang: Lang) {
  const plot = new Plot(W, H, lang);
  [["var(--fg)", 100], ["var(--market)", 68]].forEach(([color, width], i) => {
    const y = 6 + i * 26;
    plot.rect(2, y, 16, 16, "", "var(--fg)").stroke([6, y + 8], [9, y + 11], "check").stroke([9, y + 11], [14, y + 5], "check").rect(28, y, Number(width), 16, "", String(color));
  });
  return plot.svg();
}

/** Months of two years side by side, as Trends draws them. */
export function years(lang: Lang) {
  const plot = new Plot(W, H, lang), x = columns(5, [0, W]);
  [[40, 46], [30, 41], [78, 92], [62, 80], [48, 55]].forEach((pair, i) => pair.forEach((height, k) => plot.rect(x(i).x + (k * x(i).w) / 2, H - (height * H) / 100, x(i).w / 2 - 1, (height * H) / 100, "", ["var(--last)", "var(--market)"][k])));
  return plot.svg();
}

/** Weeks of the release calendar: a busy one, a quiet one and one with nothing dated. */
export function weeksAhead(lang: Lang) {
  const plot = new Plot(W, H, lang);
  [3, 1, 0].forEach((films, row) => {
    for (let i = 0; i < films; i++) plot.rect(i * 45, row * 20, 41, 14, "", i || row ? "var(--grey)" : "var(--accent)");
    if (!films) plot.rect(1, row * 20, W - 2, 12, "none");
  });
  return plot.svg();
}

/** The ring of countries. */
export function ring() {
  let from = 0;
  const arcs = [[COUNTRY_COLOR.SA, 16], [COUNTRY_COLOR.US, 53], [COUNTRY_COLOR.EG, 21], ["var(--other)", 10]].map(([color, part]) => {
    const arc = `<circle cx="21" cy="21" r="16" pathLength="100" style="fill:none;stroke:${color};stroke-width:8" stroke-dasharray="${Number(part) - 1} 100" stroke-dashoffset="${-from}"/>`;
    from += Number(part);
    return arc;
  });
  return `<svg class="ringed" viewBox="0 0 42 42" aria-hidden="true">${arcs.join("")}</svg>`;
}

/** A sample figure with each mark, which opens as a real one does. `id` gives each its own box on the page. */
export const marked = (lang: Lang, id: () => string) => {
  const figure = (value: number, mark: Parameters<typeof markHtml>[0]) => `<span class="fig"><bdi>${num(value, lang, 1e5)}</bdi>${markHtml(mark, id())}</span>`;
  return {
    down: deltaHtml({ kind: "down", pct: null }, lang, id()),
    red: figure(1.4e6, redMark("sample", ["cum_below_week"], lang)),
    amber: figure(3.1e6, amberMark("sample", num(3.1e3, lang, 100), lang)),
    grey: figure(2.2e6, greyMark("sample", [{ how: "kept", reason: ["The report prints this figure clearly.", "يطبع التقرير هذا الرقم بوضوح."] }], lang)),
  };
};
