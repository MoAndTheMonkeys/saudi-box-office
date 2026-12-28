// The pace chart: every run by its own weeks, the week read marked across all of them. Each line is named where the
// name lies clear of every other line, and nearer to its own.
import { linear, niceTop, Plot, type Point } from "../../lib/charts.ts";
import { num, type Lang } from "../../lib/fmt.ts";
import { esc } from "../../lib/markup.ts";
import { rowAt, span, type Figure, type Run } from "./run.ts";

const TOP = 14, FOOT = 26, LETTER = 6.9, LINE = 14; // px: the room over and under the plot, a name's letter and its height
/** Under this width the lines leave no room for names, and `lineNames` stands over the drawing in their place. */
const NARROW = 520;
export const lineNames = (names: string[], width: number) =>
  width >= NARROW ? "" : names.map((text, i) => `<span class="c${i}"><i></i><bdi>${esc(text)}</bdi></span>`).join("");
type Box = { x: number; y: number; w: number };

/** The place of each week across a drawing `width` px wide, from left to right. */
export const weekScale = (width: number, runs: Run[], lang: Lang) => linear([1, Math.max(2, span(runs))], [lang === "ar" ? 60 : 38, width - 12]);

/** The scale's own figures are round: "40M", not "40.0M". */
const round = (v: number, lang: Lang) => num(v, lang).replace(/\.(\d*?)0+(?!\d)/, (_, kept: string) => (kept ? `.${kept}` : ""));

/** Points along a line close enough that no label slips between two of them. */
const along = (points: Point[]) => points.flatMap(([x, y], i): Point[] => {
  const [px, py] = points[i - 1] ?? [x, y], steps = Math.ceil(Math.hypot(x - px, y - py) / 4) || 1;
  return Array.from({ length: steps }, (_, n) => [px + ((x - px) * (n + 1)) / steps, py + ((y - py) * (n + 1)) / steps]);
});
const distance = ({ x, y, w }: Box, [px, py]: Point) => Math.hypot(Math.max(x - px, 0, px - x - w), Math.max(y - py, 0, py - y - LINE));

/** Where a line's name can stand: beside its end, then over or under each of its weeks from the last back. */
function* places(points: Point[], w: number): Generator<Box> {
  const [x, y] = points.at(-1)!;
  yield { x: x + 10, y: y - LINE / 2, w };
  for (const [px, py] of [...points].reverse()) for (const dy of [-LINE - 7, 7, -LINE - 20]) for (const dx of [-w / 2, 8, -w - 8]) yield { x: px + dx, y: py + dy, w };
}

export function paceChart(runs: Run[], names: string[], week: number, of: Figure, width: number, lang: Lang, label: string, weekWord: string, height = width < NARROW ? 240 : 340): string {
  const floor = height - FOOT, weeks = span(runs), x = weekScale(width, runs, lang);
  const top = niceTop(Math.max(...runs.flatMap((run) => run.rows.map((row) => row[of].value)))), y = linear([0, top], [floor, TOP]);
  const plot = new Plot(width, height, lang), start = x(1) - 8;
  for (const v of [0, top / 2, top]) {
    plot.stroke([start, y(v)], [width, y(v)]);
    if (v) plot.text(0, y(v) + 4, round(v, lang));
  }
  plot.stroke([x(week), TOP - 6], [x(week), floor], "read");

  // the weeks are named as far as they fit, the first with its word, the week read always
  const every = Math.ceil((lang === "ar" ? 26 : 30) / (x(2) - x(1))), shown = (n: number) => n === week || ((n - 1) % every === 0 && Math.abs(x(n) - x(week)) > 34);
  for (let n = 1; n <= weeks; n++) {
    const first = n === 1 && lang === "ar" && x(week) - x(1) > 70;
    if (shown(n) && (n === 1 || lang === "en" || x(n) - x(1) > 70 || n === week)) plot.text(first ? start : x(n), height - 6, lang === "ar" ? (first ? `${weekWord} 1` : String(n)) : `W${n}`, n === week ? "lbl" : "", first ? "start" : "middle");
  }

  const lines = runs.map((run) => run.rows.map((row): Point => [x(row.week), y(row[of].value)])), paths = lines.map(along);
  for (let i = runs.length - 1; i >= 0; i--) { // the judged film's line lies on top
    const run = runs[i], cls = `c${i}`;
    plot.line(Array.from({ length: run.last.week }, (_, n) => { const row = rowAt(run, n + 1); return row ? [x(row.week), y(row[of].value)] : null; }), cls);
    run.rows.forEach((row, n) => {
      const open = [of, "weeks_in_release", "row"].some((field) => row.marks[field]?.open);
      if (open || row.week === week || row === run.last) plot.dot(lines[i][n], open ? "doubt" : `${cls}${row.week === week ? " at" : ""}`, open ? 5 : row.week === week ? 6 : 3.5);
    });
  }

  const taken: Box[] = [];
  if (width >= NARROW) lines.forEach((line, i) => {
    const text = names[i].length > 24 ? `${names[i].slice(0, 23).trim()}…` : names[i], w = text.length * LETTER;
    for (const box of places(line, w)) {
      if (box.x < start || box.x + w > width || box.y < 0 || box.y + LINE > floor - 2) continue;
      if (Math.abs(x(week) - box.x - w / 2) < w / 2 + 4) continue; // the line of the week read
      if (taken.some((other) => box.x < other.x + other.w + 8 && other.x < box.x + w + 8 && Math.abs(box.y - other.y) < LINE + 2)) continue;
      const own = Math.min(...paths[i].map((p) => distance(box, p))), others = paths.flatMap((path, n) => (n === i ? [] : path.map((p) => distance(box, p))));
      if (own < 3 || Math.min(...others, Infinity) < Math.max(own + 4, 12)) continue;
      taken.push(box);
      plot.text(box.x, box.y + 11, `\u2068${text}\u2069`, `name c${i}`); // a title keeps its own direction
      break;
    }
  });
  return plot.svg(label);
}
