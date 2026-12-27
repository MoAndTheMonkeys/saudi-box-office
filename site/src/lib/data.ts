// The one dataset (docs/adr/0004), read at build time. The site shows published reports only;
// SBO_INCLUDE_DRAFTS=1 adds complete drafts, for the private preview before launch.
import fs from "node:fs";
import path from "node:path";
import { spread, type OnValue, type Open } from "./checks";
import { ENTRY, howDecided, MARKET, settledIn, type Settled } from "./decided";
import { addDays, type Lang } from "./fmt";

// SBO_DATA points a build at another dataset: used by tests that need a state the real data is not in
const DATA = process.env.SBO_DATA ?? path.resolve(process.cwd(), "..", "data");
export const read = <T>(p: string, fallback: T): T => (fs.existsSync(path.join(DATA, p)) ? (JSON.parse(fs.readFileSync(path.join(DATA, p), "utf8")) as T) : fallback);

export type Field<T> = { value: T | null; precision?: number; printed: Record<string, string>; chosen: string; status: string; set?: string; public?: [string, string]; note?: string; readings?: Record<string, string> };
export type Entry = {
  rank: number; film_id: string; run_id: string; first_reported_week?: number;
  title: Field<string>; weeks_in_release: Field<number>; country: Field<string>; rating: Field<string>;
  week_revenue: Field<number>; week_tickets: Field<number>; cum_revenue: Field<number>; cum_tickets: Field<number>;
};
export type Report = {
  end_date: string; start: string; month: string; ordinal: number; label_ar?: string; label_en?: string; state: string;
  revenue: Field<number>; tickets: Field<number>; films_screened: Field<number>; entries: Entry[];
  sources: { id: string; sha256: string; lang: Lang; revision: number; current: boolean }[];
  checks: { rule: string; path: string; message: string; status: string; public?: [string, string]; note?: string }[];
};
export type Film = {
  id: string; title_ar: string | null; title_latin: string | null; aliases: string[]; country: string | null; countries: string[]; keys?: string[];
  runs: { id: string; first: string; last: string; weeks: string[] }[];
};
/** A report week is in one of three states: its report is shown, a report exists and is being checked, or the Commission's pages hold none. */
export type WeekStatus = "report" | "checking" | "none" | "before";
export type Week = { end_date: string; start: string; month: string; ordinal: number; report: boolean; status: WeekStatus; state?: string; pending?: boolean; editions?: string[]; online?: boolean };
export type Correction = { report: string; path: string; date: string; reason: string; old: { value: number | string | null; precision?: number | null }; new: { value: number | string | null; precision?: number | null } };
export type Poster = { source: "elcinema" | "tmdb" | "printed"; url: string; width: number; height: number; credit?: string };

const DRAFTS = process.env.SBO_INCLUDE_DRAFTS === "1";
// the public deploy sets SBO_PUBLIC=1: a build that would put unreviewed reports on the public address stops here
if (DRAFTS && process.env.SBO_PUBLIC === "1") throw new Error("SBO_INCLUDE_DRAFTS is set on a public build: drafts are for the private preview only");
const complete = (r: Report) =>
  r.entries?.length === 10 && r.month && [r.revenue, r.tickets, r.films_screened].every((f) => f?.value != null) &&
  r.entries.every((e) => e.film_id && [e.week_revenue, e.week_tickets, e.cum_revenue, e.cum_tickets, e.weeks_in_release].every((f) => f.value != null));

const all: Report[] = fs.existsSync(path.join(DATA, "reports"))
  ? fs.readdirSync(path.join(DATA, "reports")).filter((f: string) => f.endsWith(".json")).sort().map((f: string) => read<Report>(`reports/${f}`, {} as Report))
  : [];
export const reports: Report[] = all.filter((r) => (r.state === "published" || DRAFTS) && complete(r));
if (!reports.length) throw new Error("No published report to show: publish the backfill first (sbo reconcile --publish), or build the private preview with SBO_INCLUDE_DRAFTS=1");
export const byEnd = new Map(reports.map((r) => [r.end_date, r]));
export const latest = reports[reports.length - 1];
export const allFilms = read<Record<string, Film>>("films.json", {});
export const manifest = read<Record<string, { urls: string[]; available: boolean | null; last_checked: string | null; name: string }>>("sources.json", {});
const posters = read<Record<string, Poster>>("posters.json", {});
export const includesDrafts = DRAFTS;

const allWeeks = read<Week[]>("weeks.json", []);
// every report week from the start of the series to the latest report shown
export const weeks: Week[] = allWeeks
  .filter((w) => latest && w.end_date <= latest.end_date)
  .map((w) => ({ ...w, report: byEnd.has(w.end_date), status: byEnd.has(w.end_date) ? "report" : w.report || w.pending ? "checking" : "none" }));
const statusOf = new Map(weeks.map((w) => [w.end_date, w.status]));
/** How many report weeks a label month has. A month is the weeks listed under it: a week with a report is in the
 *  month the Commission printed on it, a week without one in the month that holds its Wednesday (docs/adr/0002). Only
 *  the newest month can still be running: its weeks to come are not listed yet, and each is one of its Wednesdays
 *  after the newest listed week. That is how a page tells that the month is not complete. */
export const monthSlots = (month: string): number => {
  const listed = weeks.filter((w) => w.month === month), newest = weeks[weeks.length - 1];
  if (month !== newest?.month) return listed.length;
  const [y, m] = month.split("-").map(Number);
  let coming = 0;
  for (let d = new Date(Date.UTC(y, m - 1, 1)); d.getUTCMonth() === m - 1; d.setUTCDate(d.getUTCDate() + 1)) if (d.getUTCDay() === 3 && d.toISOString().slice(0, 10) > newest.end_date) coming++;
  return listed.length + coming;
};
/** "none" only when the Commission's pages hold no report for the week; a report we hold and have not approved is "checking". */
const firstWeek = allWeeks[0]?.end_date ?? "";
/** A week before the first one the Commission ever reported is "before": nobody failed to publish it. */
export const weekStatus = (end: string): WeekStatus => statusOf.get(end) ?? (end < firstWeek ? "before" : "none");
/** The corrections log: changes made to a published figure, newest first. */
export const corrections: Correction[] = read<Correction[]>("corrections.json", []).filter((c) => byEnd.has(c.report)).sort((a, b) => b.date.localeCompare(a.date));
/** A reviewed value that differs from the text the Commission printed: both are shown (the printed text is never dropped). */
export const misprint = (f: Field<unknown>) => (howDecided(f) === "fixed" ? { printed: f.printed[f.chosen], set: f.set! } : null);
// A number that failed a check is still shown, with a red mark and the reason.
export const unverified = read<{ open: Open[] }>("review.json", { open: [] }).open;
/** Every open check, once on each value it doubts (checks.ts): for a ticket price, both halves of the row. */
export const openMarks = spread(unverified);
const openChecks = new Map<string, OnValue[]>();
for (const o of openMarks) {
  const k = `${o.report}|${o.path}`;
  openChecks.set(k, [...(openChecks.get(k) ?? []), o]);
}
/** The path of a top-10 row's value, as review.json names it. */
export const at = (e: Entry, name: (typeof ENTRY)[number]) => `entries/${e.rank}/${name}`;
/** The value a path names, or null for a path that names no single value ("entries/3", "label"). */
export function fieldAt(end: string, p: string): Field<number | string> | null {
  const r = byEnd.get(end)!, [name, rank, inner] = p.split("/");
  const of = (name === "entries" ? r.entries.find((e) => e.rank === Number(rank)) : r) as unknown as Record<string, Field<number | string>>;
  return PLACED.test(p) ? (of[inner ?? name] ?? null) : null;
}
/** The open checks on one value of a report (path as in review.json: "revenue", "entries/3", "entries/3/cum_revenue"). */
export const alarms = (end: string, p: string): OnValue[] => openChecks.get(`${end}|${p}`) ?? [];
/** The kind of every open check on a top-10 row: the row itself and each of its fields. */
export const rowAlarms = (end: string, rank: number): string[] => [...openChecks].filter(([k]) => k === `${end}|entries/${rank}` || k.startsWith(`${end}|entries/${rank}/`)).flatMap(([, v]) => v.map((o) => o.kind));
export const lastChecked = Object.values(manifest).map((s) => s.last_checked ?? "").sort().pop() ?? "";

export type RunRow = { end: string; report: Report; entry: Entry };
/** Each film's entries in the reports shown, grouped by run, oldest first. */
const runRows = new Map<string, RunRow[]>();
for (const r of reports) for (const e of r.entries) {
  if (!runRows.has(e.run_id)) runRows.set(e.run_id, []);
  runRows.get(e.run_id)!.push({ end: r.end_date, report: r, entry: e });
}
export const runOf = (runId: string) => runRows.get(runId) ?? [];
// A film as the reports shown describe it: its country and runs come from those rows, never from an unpublished report.
export const films: Film[] = Object.values(allFilms).filter((f) => f.runs.some((r) => runRows.has(r.id))).map((f) => {
  const seen = f.runs.flatMap((r) => runOf(r.id)).map((x) => x.entry.country.value).filter((c): c is string => !!c);
  return { ...f, runs: f.runs.filter((r) => runRows.has(r.id)), country: seen[seen.length - 1] ?? null, countries: [...new Set(seen)].sort() };
});
const shown = new Map(films.map((f) => [f.id, f]));
const inBuild = (url: string) => fs.existsSync(path.join(process.cwd(), "public", url));
/** A film's poster, when there is one to show: a local file must exist in this build. */
export const posterOf = (id: string | undefined): Poster | undefined => {
  const p = id ? posters[id] : undefined;
  return p && (p.source === "tmdb" || inBuild(p.url)) ? p : undefined;
};
/** The address of a poster for a small box: TMDB's own small size, or the small copy the poster step keeps beside a stored file. */
export const smallPoster = (p: Poster): string => {
  if (p.source === "tmdb") return p.url.replace("/t/p/w342/", "/t/p/w185/");
  const s = p.url.replace(/^\/posters\//, "/posters/s/");
  return inBuild(s) ? s : p.url;
};

const settledAt = new Map(reports.flatMap((r) => [...settledIn(r)].map(([p, s]) => [`${r.end_date}|${p}`, s] as const)));
/** What decisions settled on one value of a report (path as in review.json). */
export const settledOn = (end: string, p: string): Settled[] => settledAt.get(`${end}|${p}`) ?? [];
/** The values the week page shows in a place of their own (WeekView.astro): a market figure, a top-10 row by
 *  its title, and each value of the row. */
const PLACED = new RegExp(`^(${MARKET.join("|")}|entries/\\d+(/(${ENTRY.join("|")}))?)$`);
/** Every other path a report's open checks and decisions name: the label, the header, an image, the report as a whole
 *  (""), or one a new check brings. The week's name carries their marks, so none goes unmarked. */
export const headPaths = (end: string): string[] =>
  [...new Set([...openChecks.keys(), ...settledAt.keys()].map((k) => k.split("|")).filter(([e, p]) => e === end && !PLACED.test(p)).map(([, p]) => p))].sort();
const decisions = read<{ titles?: Record<string, string>; title_sources?: Record<string, { source: string }> }>("decisions.json", {});
const tally = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});
/** The films shown whose English title a decision took from another site than the Commission's, counted by that site. */
export function titleSource(f: Film) {
  const key = f.keys?.find((k) => f.title_latin && decisions.titles?.[k] === f.title_latin);
  const source = key && decisions.title_sources?.[key]?.source;
  return source && /^https?:\/\//.test(source) ? new URL(source).hostname.replace(/^www\./, "") : null;
}
export const outsideTitles = tally(films.map(titleSource).filter((host): host is string => !!host));
export const filmRuns = (f: Film) => f.runs.map((r) => ({ id: r.id, rows: runOf(r.id) })).filter((r) => r.rows.length);

export function filmTitle(f: Film | undefined, lang: Lang, printed?: string) {
  if (!f) return printed ?? "";
  return (lang === "ar" ? (f.title_ar ?? f.title_latin) : (f.title_latin ?? f.title_ar)) ?? printed ?? f.id;
}
export const film = (id: string) => shown.get(id) ?? allFilms[id];

/** The report one report week earlier, or what stands in its place. */
export function neighbour(end: string, days: number): { end: string; report: Report | null; status: WeekStatus } {
  const e = addDays(end, days);
  return { end: e, report: byEnd.get(e) ?? null, status: weekStatus(e) };
}

/** Where a figure came from: the official address of the chosen source, when it is still online. */
export function sourceLink(r: Report, id?: string) {
  const s = r.sources.find((x) => x.id === (id ?? r.revenue.chosen)) ?? r.sources[0];
  const m = s ? manifest[s.sha256] : undefined;
  return { url: m?.urls?.[0] ?? null, available: m?.available !== false && !!m?.urls?.length, lang: s?.lang ?? "ar", name: m?.name ?? "" };
}
