// The small pictures that explain a word, on the FAQ and in the tour: the site's own bars, lines and marks with sample
// figures in them.
import { columns, linear, Plot } from "./charts";
import { num, type Lang } from "./fmt";
import { markHtml } from "./markup";
import { amberMark, greyMark, redMark } from "./why";

const [W, H] = [132, 56];

/** Weeks as bars, `heights` out of 100 (null: a week with no report). One may be lit and carry a figure, `before` puts the
 *  blue tick of a year earlier on each, `numbered` writes the week of the run under them. */
export function bars(lang: Lang, heights: (number | null)[], { lit = -1, figure = "", before = [] as number[], numbered = false } = {}) {
  const foot = numbered ? H - 14 : H, x = columns(heights.length, [0, W]), y = linear([0, 100], [foot, figure ? 14 : 2]), plot = new Plot(W, H, lang);
  heights.forEach((height, i) => {
    const { x: left, w, mid } = x(i), top = height === null ? foot - 9 : y(height);
    plot.rect(left, top, w, foot - top, height === null ? "none" : i === lit ? "now" : "");
    if (before[i]) plot.rect(left - 1, y(before[i]), w + 2, 2, "last");
    if (i === lit && figure) plot.text(mid, top - 4, figure, "lbl", "middle");
    if (numbered) plot.text(mid, H - 2, String(i + 1), i === lit ? "lbl" : "", "middle");
  });
  return plot.svg();
}

/** Two runs from their own first week, read at the same week. */
export function pace(lang: Lang, w = W, h = H) {
  const x = linear([0, 5], [4, w - 4]), y = linear([0, 100], [h - 2, 2]), plot = new Plot(w, h, lang);
  const run = (values: number[], cls: string) => plot.line(values.map((v, i) => [x(i), y(v)]), cls).dot([x(2), y(values[2])], cls, 4);
  plot.stroke([x(2), 0], [x(2), h]);
  run([30, 62, 78, 88, 94, 97], "");
  run([18, 42, 58], "now");
  return plot.svg();
}

/** A sample figure with each mark, which opens as a real one does. `id` gives each its own box on the page. */
export const marked = (lang: Lang, id: () => string) => {
  const figure = (value: number, mark: Parameters<typeof markHtml>[0]) => `<span class="fig"><bdi>${num(value, lang, 1e5)}</bdi>${markHtml(mark, id())}</span>`;
  return {
    red: figure(1.4e6, redMark("sample", ["cum_below_week"], lang)),
    amber: figure(3.1e6, amberMark("sample", num(3.1e3, lang, 100), lang)),
    grey: figure(2.2e6, greyMark("sample", [{ how: "kept", reason: ["The report prints this figure clearly.", "يطبع التقرير هذا الرقم بوضوح."] }], lang)),
  };
};
