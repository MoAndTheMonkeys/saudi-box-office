// The ten measures of a run: what the pages of a build print and what Compare sets side by side. Pure.
import { rowAt, type Bench, type Figure, type Marked, type Row, type Run } from "../client/compare/run.ts";
import { addDays, over, sum, type Bounds, type Fig } from "./fmt.ts";

/** What a measure rests on: its reports, each with the values whose marks it carries. A `floor` is written with a plus. */
type Basis<Report> = { from: [Report, fields: string[]][]; floor?: boolean };
type Printed = Fig & Basis<Row>;
type Derived = Bounds & Basis<Marked>;
export type Measure = Printed | Derived;
/** Null where the reports cannot tell. */
export type Measures = Record<"total" | "tickets" | "best" | "weeks" | "rank", Printed> & Record<"opening" | "w2", Printed | null> & Record<"share" | "atp", Derived> & { hold: Derived | null };

const COUNTED = ["week_revenue", "weeks_in_release"]; // a week of a run is known by its printed counter
const printed = (row: Row, name: Figure, fields: string[] = [name]): Printed => ({ ...row[name], from: [[row, fields]] });
const exact = (value: number, rows: Row[], floor?: boolean): Printed => ({ value, precision: 0, from: rows.map((row) => [row, []]), floor });

/** Week 1 is usually a part week (films open on Thursday), so week 2 is the first full one and the base of the hold. */
export function measures(run: Run, { latest, market }: Bench): Measures {
  const { rows, last } = run, [one, two, three] = [1, 2, 3].map((week) => rowAt(run, week));
  const left = last.end !== latest; // a film out of the top 10 goes on selling, so its printed totals are floors
  const best = rows.reduce((a, b) => (b.week_revenue.value > a.week_revenue.value ? b : a)), rank = Math.min(...rows.map((row) => row.rank));
  const shares = rows.map((row): Derived => {
    const all = market.get(row.end)!;
    return { ...over(row.week_revenue, all.revenue), from: [[row, ["week_revenue"]], [all, ["revenue"]]] };
  });
  return {
    total: { ...printed(last, "cum_revenue"), floor: left }, tickets: { ...printed(last, "cum_tickets"), floor: left },
    opening: one ? printed(one, "week_revenue", COUNTED) : null,
    w2: two ? printed(two, "week_revenue", COUNTED) : null,
    hold: two && three && addDays(two.end, 7) === three.end ? { ...over(three.week_revenue, two.week_revenue), from: [[two, COUNTED], [three, COUNTED]] } : null,
    best: printed(best, "week_revenue"),
    weeks: exact(rows.length, rows, run.floor),
    rank: exact(rank, rows.filter((row) => row.rank === rank)),
    // the rounding may hide that another week was the best: every week's bounds count
    share: { ...shares.reduce((a, b) => (b.value > a.value ? b : a)), low: Math.max(...shares.map((s) => s.low)), high: Math.max(...shares.map((s) => s.high)) },
    atp: { ...over(sum(rows.map((row) => row.week_revenue)), sum(rows.map((row) => row.week_tickets))), from: rows.map((row) => [row, ["week_revenue", "week_tickets"]]) },
  };
}
