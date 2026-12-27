// What the pages select from the reports: the market's weeks, and one week's place among them.
import { COUNTRY_COLOR } from "./colors";
import { byEnd, film, filmTitle, neighbour, reports, runOf, type Entry, type Report, type RunRow } from "./data";
import { addDays, fig, share, sum, t, type Lang } from "./fmt";

export type YearLine = { year: string; weeks: { end: string; report: Report | null }[] };
/** The newest `n` years side by side, newest first: every week of the year of `end`, and the week each earlier year has in
 *  its place, 364 days before (as `sameWeek` pairs them). A year with no report is left out. */
export function yearLines(end: string, n = 3): YearLine[] {
  const year = end.slice(0, 4), ends: string[] = [];
  for (let e = end; e.startsWith(year); e = addDays(e, -7)) ends.unshift(e);
  for (let e = addDays(end, 7); e.startsWith(year); e = addDays(e, 7)) ends.push(e);
  return Array.from({ length: n }, (_, back) => ({ year: String(+year - back), weeks: ends.map((e) => addDays(e, -364 * back)).map((e) => ({ end: e, report: byEnd.get(e) ?? null })) }))
    .filter((line) => line.weeks.some((w) => w.report));
}

export type YearRow = { year: string; end: string; report: Report | null };
/** The same report week in every year held: this week, then 364 days back for each earlier year, newest first. A year
 *  is counted from the report's own: 364 days before 30 December is 1 January of the same calendar year. */
export function sameWeek(end: string): YearRow[] {
  const out: YearRow[] = [];
  for (let e = end; e >= reports[0].end_date; e = addDays(e, -364)) out.push({ year: String(+end.slice(0, 4) - out.length), end: e, report: byEnd.get(e) ?? null });
  return out;
}

export type Share = { months: string[]; keys: string[]; rows: Record<string, number>[]; held: number[] };
/** Top-10 revenue by printed country for the 12 label months ending with the month of `end`. */
export function shareData(end: string): Share {
  const lastMonth = byEnd.get(end)!.month;
  const months: string[] = [];
  let [y, m] = lastMonth.split("-").map(Number);
  for (let i = 0; i < 12; i++) {
    months.unshift(`${y}-${String(m).padStart(2, "0")}`);
    if (--m === 0) { m = 12; y--; }
  }
  const inWin = reports.filter((r) => months.includes(r.month) && r.end_date <= end);
  const totals: Record<string, number> = {};
  for (const r of inWin) for (const e of r.entries) totals[e.country.value ?? "??"] = (totals[e.country.value ?? "??"] ?? 0) + e.week_revenue.value!;
  // every country with its own colour gets its own band, largest first; the rest are "Other"
  const others = Object.keys(totals).filter((k) => k !== "SA" && k in COUNTRY_COLOR).sort((a, b) => totals[b] - totals[a]);
  const keys = ["SA", ...others, "XX"];
  const rows = months.map((mo) => {
    const row: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
    for (const r of inWin.filter((r) => r.month === mo)) for (const e of r.entries) row[keys.includes(e.country.value ?? "") ? e.country.value! : "XX"] += e.week_revenue.value!;
    return row;
  });
  return { months, keys, rows, held: months.map((mo) => inWin.filter((r) => r.month === mo).length) };
}

/** The Saudi films' part of a report's top-10 revenue. */
export function saudiShare(r: Report) {
  const revenue = (saudi: boolean) => sum(r.entries.filter((e) => (e.country.value === "SA") === saudi).map((e) => fig(e.week_revenue)));
  return share(revenue(true), revenue(false));
}

/** How an entry moved against the week before: a new film, one that came back, or places gained and lost. */
export function movement(e: Entry, r: Report): { kind: "new" | "back" } | { kind: "up" | "down"; places: number } | null {
  const before = neighbour(r.end_date, -7).report;
  if (!before) return null;
  if (runOf(e.run_id)[0].end === r.end_date) return e.first_reported_week ? null : { kind: "new" };
  const was = before.entries.find((x) => x.run_id === e.run_id);
  if (!was) return { kind: "back" };
  return was.rank === e.rank ? null : { kind: was.rank > e.rank ? "up" : "down", places: Math.abs(was.rank - e.rank) };
}

/** A run's weekly figure, one slot a report week from its first to `upTo` (its last by default): null where the film has none. */
export function runSeries(rows: RunRow[], by: "week_revenue" | "week_tickets" = "week_revenue", upTo = rows[rows.length - 1].end) {
  const found = new Map(rows.map((r) => [r.end, r.entry[by].value])), out: (number | null)[] = [];
  for (let end = rows[0].end; end <= upTo; end = addDays(end, 7)) out.push(found.get(end) ?? null);
  return out;
}

/** The week's market revenue cut into its films, for a Split: the top 10 in rank order, then every other film together. */
export function filmParts(r: Report, lang: Lang) {
  const market = fig(r.revenue), ten = sum(r.entries.map((e) => fig(e.week_revenue)));
  return [
    ...r.entries.map((e) => ({ short: "", name: filmTitle(film(e.film_id), lang), figure: fig(e.week_revenue), fill: e.country.value === "SA" ? COUNTRY_COLOR.SA : undefined })),
    { short: "", name: t(lang, "Other films", "أفلام أخرى"), figure: { value: market.value - ten.value, precision: market.precision + ten.precision }, quiet: true },
  ];
}
