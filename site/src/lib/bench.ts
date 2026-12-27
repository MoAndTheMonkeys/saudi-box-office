// Every run in the reports shown and the market it ran in, as Compare loads them (/data/bench.json) and as the pages read them.
import { FIGURES, unpack, type Marks, type Packed } from "../client/compare/run.ts";
import { alarms, byEnd, fieldAt, filmRuns, films, latest, misprint, posterOf, settledOn, smallPoster, weeks, weekStatus, type RunRow } from "./data";
import { addDays, fig } from "./fmt";
import { measures, type Measures } from "./measures";

/** "Weeks in the top 10" counts the reports a run appears in. It is a floor, written with a plus, when a week of the
 *  run has no report to count: the film was already running at the first report ever published, a week inside the run
 *  has none, or the week after its last one has none (the film may still have been in the top 10). */
function weeksFloor(rows: RunRow[]): boolean {
  const first = rows[0], last = rows[rows.length - 1];
  const opened = addDays(first.end, -7 * ((first.entry.weeks_in_release.value ?? 1) - 1)); // the week the run's own counter calls week 1
  for (let e = opened; e <= last.end; e = addDays(e, 7)) if (weekStatus(e) !== "report") return true;
  const after = addDays(last.end, 7);
  return after <= latest.end_date && weekStatus(after) !== "report";
}
/** The marks of a report's values, under the names Compare gives them; undefined when there is none, which JSON leaves out. */
function marksOf(end: string, paths: Record<string, string>): Marks | undefined {
  const marked = Object.entries(paths).flatMap(([name, path]) => {
    const open = alarms(end, path).map((o) => o.kind), field = fieldAt(end, path), settled = settledOn(end, path);
    const mark = { ...(open.length && { open }), printed: (field && misprint(field)?.printed) ?? undefined, ...(settled.length && { settled }) };
    return open.length || mark.printed !== undefined || settled.length ? [[name, mark] as const] : [];
  });
  return marked.length ? Object.fromEntries(marked) : undefined;
}

export const packed: Packed = {
  through: latest.end_date,
  weeks: weeks.map(({ end_date: end }) => {
    const report = byEnd.get(end);
    return report ? [end, [report.revenue.value!, fig(report.revenue).precision], marksOf(end, { revenue: "revenue" })] : [end, null];
  }),
  runs: films.flatMap((film) => filmRuns(film).map(({ id, rows }): Packed["runs"][number] => {
    const poster = posterOf(film.id);
    return {
      id, film: film.id, en: film.title_latin, ar: film.title_ar, country: film.country, poster: poster && smallPoster(poster), floor: weeksFloor(rows) || undefined,
      rows: rows.map(({ end, entry }) => [end, entry.weeks_in_release.value!, entry.rank, FIGURES.map((name) => [entry[name].value!, fig(entry[name]).precision]),
        marksOf(end, Object.fromEntries([...FIGURES, "weeks_in_release", "row"].map((name) => [name, `entries/${entry.rank}${name === "row" ? "" : `/${name}`}`])))]),
    };
  })),
};
const bench = unpack(packed);
/** The measures of every run, by its id. */
export const MEASURES = new Map([...bench.runs].map(([id, run]) => [id, measures(run, bench)]));
/** Where a value stands among all runs: 3 means "top 3%". Null when it is in the lower half. */
export function topPct(kind: keyof Measures, v: number | undefined): number | null {
  if (v === undefined) return null;
  const pool = [...MEASURES.values()].flatMap((m) => m[kind]?.value ?? []), above = pool.filter((x) => x > v).length / pool.length;
  return above <= 0.5 ? Math.max(1, Math.round(above * 100)) : null;
}
