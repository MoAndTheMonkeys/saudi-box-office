// The runs Compare sets side by side, and what each had made at one week of its run. Pure, so tests/compare.test.ts can
// give it runs the reports do not hold.
import type { Settled } from "../../lib/decided.ts";
import { addDays, change, type Change, type Fig } from "../../lib/fmt.ts";

/** A row's figures, in the order /data/bench.json lists them. */
export const FIGURES = ["week_revenue", "week_tickets", "cum_revenue", "cum_tickets"] as const;
export type Figure = (typeof FIGURES)[number];
/** What marks a value: the kinds of its open checks, the misprint shown corrected, the decisions that settled it.
 *  By field; "row" is a check on a whole row of a top 10. */
export type Marks = Record<string, { open?: string[]; printed?: string; settled?: Settled[] }>;

type Pair = [value: number, precision: number];
/** /data/bench.json (pages/data/bench.json.ts). `floor`: a week of the run has no report, so its weeks are a minimum. */
export type Packed = {
  through: string;
  weeks: [end: string, revenue: Pair | null, marks?: Marks][];
  runs: { id: string; film: string; en: string | null; ar: string | null; country: string | null; poster?: string; floor?: boolean; rows: [end: string, week: number, rank: number, figures: Pair[], marks?: Marks][] }[];
};

/** Values of one report with their marks. `at` begins the path that review.json gives each of them. */
export type Marked = { end: string; at: string; marks: Marks };
export type Row = Marked & { week: number; rank: number } & Record<Figure, Fig>;
export type Market = Marked & { revenue: Fig };
export type Run = Omit<Packed["runs"][number], "rows"> & { rows: Row[]; last: Row };
/** `market` holds the weeks that have a report, `latest` is the newest of them. */
export type Bench = { latest: string; market: Map<string, Market>; runs: Map<string, Run> };

const figure = ([value, precision]: Pair): Fig => ({ value, precision });
export function unpack({ through, weeks, runs }: Packed): Bench {
  return {
    latest: through,
    market: new Map(weeks.flatMap(([end, revenue, marks = {}]) => (revenue ? [[end, { end, at: "", marks, revenue: figure(revenue) }]] : []))),
    runs: new Map(runs.map((run) => {
      const rows = run.rows.map(([end, week, rank, figures, marks = {}]) =>
        ({ end, week, rank, at: `entries/${rank}/`, marks, ...Object.fromEntries(FIGURES.map((name, i) => [name, figure(figures[i])])) }) as Row);
      return [run.id, { ...run, rows, last: rows.at(-1)! }];
    })),
  };
}

export const rowAt = (run: Run, week: number) => run.rows.find((row) => row.week === week);
/** The last week of run that any of the films reached. */
export const span = (runs: Run[]) => Math.max(...runs.map((run) => run.last.week));
/** The week a comparison opens on: the latest that every film has, else the judged film's latest. */
export const sharedWeek = (runs: Run[]) => runs[0].rows.findLast((row) => runs.every((run) => rowAt(run, row.week)))?.week ?? runs[0].last.week;

export const showing = (bench: Bench, run: Run) => run.last.end === bench.latest;
/** A run left the top 10 when the week after its last has a report without it. With no report there, nobody knows. */
export const left = (bench: Bench, run: Run) => bench.market.has(addDays(run.last.end, 7));
/** Why a run has no figure at a week. `week` is the one the reason names. */
export function absence(bench: Bench, run: Run, week: number): { why: "late" | "left" | "unreported" | "ahead" | "outside" | "gap"; week: number } {
  const [first] = run.rows, { last } = run;
  if (week < first.week) return { why: "late", week: first.week };
  if (week <= last.week) return { why: bench.market.has(addDays(first.end, 7 * (week - first.week))) ? "outside" : "gap", week };
  return { why: showing(bench, run) ? "ahead" : left(bench, run) ? "left" : "unreported", week: last.week };
}

type Rival = { run: Run; row: Row };
/** The judged film against its strongest rival at a week: the leader or, when the judged film leads, the nearest. */
export type Verdict =
  | { is: "absent" }
  | { is: "alone"; row: Row }
  | { is: "level" | "close"; row: Row; rival: Rival }
  | { is: "leads" | "trails"; row: Row; rival: Rival; gap: Gap };
export function verdict([judged, ...others]: Run[], week: number, name: Figure): Verdict {
  const row = rowAt(judged, week), rivals = others.flatMap((run) => { const at = rowAt(run, week); return at ? [{ run, row: at }] : []; });
  if (!row) return { is: "absent" };
  if (!rivals.length) return { is: "alone", row };
  const rival = rivals.reduce((best, one) => (one.row[name].value > best.row[name].value ? one : best));
  const { kind } = change(row[name], rival.row[name]);
  if (kind === "flat" || kind === "unclear") return { is: kind === "flat" ? "level" : "close", row, rival };
  return { is: kind === "up" ? "leads" : "trails", row, rival, gap: gap(row[name], rival.row[name]) };
}

/** How far apart two figures are, in steps of the coarser one's rounding. `under`: by less than one step. */
export type Gap = Fig & { under: boolean };
export function gap(a: Fig, b: Fig): Gap {
  const precision = Math.max(a.precision, b.precision, 1), steps = Math.round(Math.abs(a.value - b.value) / precision);
  return { value: (steps || 1) * precision, precision, under: !steps };
}

/** A change between two counts that may each be a floor: only a direction that no uncounted week can turn is claimed. */
export function floorChange(now: number, nowFloor: boolean, before: number, beforeFloor: boolean): (Change & { floor?: boolean }) | null {
  const c = change({ value: now, precision: 0 }, { value: before, precision: 0 });
  if (!nowFloor && !beforeFloor) return c;
  return (c.kind === "up" && !beforeFloor) || (c.kind === "down" && !nowFloor) ? { kind: c.kind, pct: null, floor: true } : null;
}
