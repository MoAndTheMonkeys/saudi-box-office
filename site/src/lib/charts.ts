// Drawing for every chart, as SVG text: a page calls it at build time and a browser module calls it live, so nothing
// here may import data or node. Coordinates are always given left to right; Plot alone mirrors them for Arabic.
import { esc } from "./markup.ts";
import type { Lang } from "./fmt";

export type Point = [x: number, y: number];
type Anchor = "start" | "middle" | "end";

/** One drawing. Each method adds a shape; `svg` closes it. Colours come from the class of a shape (base.css, "charts"). */
export class Plot {
  readonly w: number;
  readonly h: number;
  readonly lang: Lang;
  private shapes: string[] = [];
  constructor(w: number, h: number, lang: Lang) { this.w = w; this.h = h; this.lang = lang; }
  private x = (x: number) => (this.lang === "ar" ? this.w - x : x).toFixed(1);
  private at = ([x, y]: Point) => `${this.x(x)} ${y.toFixed(1)}`;
  add(shape: string) { this.shapes.push(shape); return this; }

  text(x: number, y: number, s: string, cls = "", anchor: Anchor = "start") {
    const rtl = this.lang === "ar", side = rtl && anchor !== "middle" ? (anchor === "start" ? "end" : "start") : anchor;
    // an svg runs left to right (base.css), so an Arabic label carries its own direction
    return this.add(`<text x="${this.x(x)}" y="${y.toFixed(1)}" class="${cls}" text-anchor="${side}">${esc(rtl ? `\u202b${s}\u202c` : s)}</text>`);
  }
  rect(x: number, y: number, w: number, h: number, cls = "", fill = "") {
    return this.add(`<rect x="${this.x(this.lang === "ar" ? x + w : x)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" class="${cls}"${fill && ` style="--c:${fill}"`}/>`);
  }
  dot(p: Point, cls = "", r = 3) { return this.add(`<circle class="${cls}" cx="${this.x(p[0])}" cy="${p[1].toFixed(1)}" r="${r}"/>`); }
  stroke(from: Point, to: Point, cls = "grid") { return this.add(`<path class="${cls}" d="M${this.at(from)}L${this.at(to)}"/>`); }

  /** A series: solid through neighbouring weeks, dashed across weeks with no figure (null), a dot on a week that has
   *  no neighbour. So a missing week is seen, and no figure is left undrawn. */
  line(points: (Point | null)[], cls = "") {
    const runs = runsOf(points);
    runs.forEach((run, i) => {
      if (i) this.stroke(runs[i - 1].at(-1)!, run[0], `ln gap ${cls}`);
      if (run.length > 1) this.add(`<path class="ln ${cls}" d="M${run.map(this.at).join("L")}"/>`);
      else this.dot(run[0], cls);
    });
    return this;
  }
  /** `label` is what a screen reader hears; without one the drawing is decoration. */
  svg(label = "", cls = "chart") {
    const name = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
    return `<svg class="${cls}" viewBox="0 0 ${this.w} ${this.h}" ${name}>${this.shapes.join("")}</svg>`;
  }
}

/** Neighbouring points together: a null ends one run and the next point starts another. */
export function runsOf<T>(points: (T | null)[]): T[][] {
  const runs: T[][] = [[]];
  for (const p of points) {
    if (p != null) runs.at(-1)!.push(p);
    else runs.push([]);
  }
  return runs.filter((run) => run.length);
}

/** A straight scale from the values `[d0, d1]` to the places `[r0, r1]`. */
export const linear = ([d0, d1]: Point, [r0, r1]: Point) => (v: number) => r0 + ((v - d0) / (d1 - d0 || 1)) * (r1 - r0);
/** `n` equal columns between two places: each column's start, width and middle. `gap` is the empty share of a slot. */
export const columns = (n: number, [from, to]: Point, gap = 0.25) => {
  const slot = (to - from) / n, w = slot * (1 - gap);
  return (i: number) => ({ x: from + slot * i + (slot - w) / 2, w, mid: from + slot * (i + 0.5) });
};
/** The round value a scale ends at, just over the largest figure. */
export const niceTop = (v: number) => {
  const step = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((k) => k * step).find((x) => x >= v * 1.08) ?? v * 1.2;
};
/** Label heights moved apart until neighbours are `gap` px from each other, none under `bottom`, in the order given. */
export function apart(ys: number[], gap: number, bottom: number): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]), out = [...ys];
  order.forEach((i, n) => { if (n) out[i] = Math.max(out[i], out[order[n - 1]] + gap); });
  order.reverse().forEach((i, n) => { out[i] = Math.min(out[i], n ? out[order[n - 1]] - gap : bottom); });
  return out;
}

/** The shape of a run in a table's row: no axes, its last point marked. */
export function spark(values: (number | null)[], lang: Lang, w: number, h: number, cls = "") {
  const top = Math.max(...values.map((v) => v ?? 0)) || 1, x = linear([0, values.length - 1], [3, w - 3]), y = linear([0, top], [h - 3, 3]);
  const points = values.map((v, i): Point | null => (v == null ? null : [x(i), y(v)]));
  const plot = new Plot(w, h, lang).line(points, cls), last = points.at(-1);
  if (last) plot.dot(last, cls, 2.5);
  return plot.svg("", "spark");
}
