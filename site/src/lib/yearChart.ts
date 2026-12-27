// Years laid over each other: one line a year, with names on it. The lines are an svg that stretches with the page; the
// names are html over it, so their type keeps its size at any width and a figure there keeps its marks and its link.
import { linear, niceTop, Plot, type Point } from "./charts.ts";
import type { Lang } from "./fmt.ts";

export type Line = { cls: string; values: (number | null)[] };
/** A name on the chart: the line and the week it belongs to, and the room its words take in px. Those likeliest to meet go
 *  first: their places are weighed together soonest. */
export type Name = { line: number; at: number; width: number; height: number };
/** Where a name stands: its point, in percent of the drawing, and from there to the corner of its words, in px. */
export type Placed = { left: number; top: number; dx: number; dy: number };
type Box = [x0: number, y0: number, x1: number, y1: number];

/** The room around the drawing that a name may use, in px: over it, and past its end. */
export const ROOM = { over: 34, past: 40 };
/** The page shows the drawing at `w` x `h` at least, and up to about twice that. */
const SCALES = [1, 1.5, 2];

/** Points along a line close enough together that no name can lie on it unseen. */
const inkOf = (points: (Point | null)[]) => {
  const drawn = points.filter((p) => p !== null);
  return drawn.flatMap(([x, y], i) => {
    const [nx, ny] = drawn[i + 1] ?? [x, y], steps = Math.ceil(Math.hypot(nx - x, ny - y) / 3) || 1;
    return Array.from({ length: steps }, (_, k): Point => [x + ((nx - x) * k) / steps, y + ((ny - y) * k) / steps]);
  });
};
/** The places a name may take beside its point: at its side, over it and under it, each a little further every time. */
const placesOf = ({ width, height }: Name) => [0, 7, 14, 21, 28, 35, 42].flatMap((step): Point[] => [
  [9, step - height / 2], [9, -step - height / 2], [-width - 9, -height / 2 - step],
  ...[0.5, 0.2, 0.8, 0, 1].flatMap((back): Point[] => [[-width * back, -height - 7 - step], [-width * back, 7 + step]]),
]);
const meet = (a: Box, b: Box) => a[0] < b[2] + 4 && b[0] < a[2] + 4 && a[1] < b[3] && b[1] < a[3];

/** Draws the lines and finds the names places near their points that no line runs through and no two share, at any size the
 *  page shows. Coordinates run left to right, places from the page's reading start. */
export function yearChart(lines: Line[], names: Name[], [w, h]: readonly [number, number], lang: Lang, label: string) {
  const top = niceTop(Math.max(...lines.flatMap((l) => l.values.map((v) => v ?? 0))));
  const x = linear([0, lines[0].values.length - 1], [0, w]), y = linear([0, top], [h, 0]), plot = new Plot(w, h, lang);
  for (const v of [0, top / 2]) plot.stroke([0, y(v)], [w, y(v)]);
  const drawn = lines.map((l) => l.values.map((v, i): Point | null => (v == null ? null : [x(i), y(v)])));
  drawn.forEach((points, i) => plot.line(points, lines[i].cls));

  const ink = drawn.flatMap(inkOf);
  const options = names.map((name) => {
    const [px, py] = drawn[name.line][name.at]!;
    plot.stroke([px, py], [px, py], `ln point ${lines[name.line].cls}`); // a stroke of no length: a dot that never stretches
    return placesOf(name).map(([dx, dy]) => {
      const boxes = SCALES.map((s): Box => [px * s + dx, py * s + dy, px * s + dx + name.width, py * s + dy + name.height]);
      const cost = boxes.reduce((sum, [x0, y0, x1, y1], i) => {
        const s = SCALES[i], outside = x0 < 0 || y0 < -ROOM.over || x1 > w * s + ROOM.past || y1 > h * s;
        return sum + (outside ? 9999 : 0) + 20 * ink.filter(([ix, iy]) => ix * s > x0 - 3 && ix * s < x1 + 3 && iy * s > y0 - 1 && iy * s < y1 + 1).length;
      }, Math.hypot(dx + name.width / 2, dy + name.height / 2) / 10);
      return { cost, boxes, placed: { left: (100 * px) / w, top: (100 * py) / h, dx, dy } };
    }).sort((a, b) => a.cost - b.cost);
  });
  // every way to place them all, cheapest first, given up as soon as it must cost more than the best one found
  type Option = (typeof options)[number][number];
  let best = { cost: Infinity, chosen: [] as Option[] };
  const place = (chosen: Option[], cost: number) => {
    if (chosen.length === names.length) best = { cost, chosen };
    const rest = options.slice(chosen.length + 1).reduce((sum, [cheapest]) => sum + cheapest.cost, 0);
    for (const next of options[chosen.length] ?? []) {
      if (cost + next.cost + rest >= best.cost) break;
      const met = chosen.filter((c) => c.boxes.some((box, i) => meet(box, next.boxes[i]))).length;
      if (cost + next.cost + 999 * met + rest < best.cost) place([...chosen, next], cost + next.cost + 999 * met);
    }
  };
  place([], 0);
  return { svg: plot.svg(label), top, placed: best.chosen.map((c): Placed => c.placed) };
}
