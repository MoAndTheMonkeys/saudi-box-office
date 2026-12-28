// What data/ says, worked out here apart from the pages, so a page and its test cannot be wrong together. Only the pure
// rules are the site's own (words, rounding, which values a check or a decision marks), and tests/*.test.ts hold each of
// those by itself. No figure is typed in: a new week changes what the tests expect along with what the pages show.
import fs from "node:fs";
import path from "node:path";
import { spread, type Open } from "../src/lib/checks";
import type { Coming } from "../src/lib/coming";
import type { Entry, Field, Film, Report } from "../src/lib/data";
import { ENTRY, howDecided, MARKET, settledIn } from "../src/lib/decided";
import { COUNTRY_COLOR } from "../src/lib/colors";
import { addDays, change, CHANGE_WORD, fig, num, over, pct, sar, share, type Bounds, type Fig, type Lang } from "../src/lib/fmt";
import { amberMark, changeWhy, greyMark, redMark } from "../src/lib/why";

export const LANGS = ["en", "ar"] as const;
/** The dataset the build read: SBO_DATA, or the repo's own (the tests run in site/). */
const data = (name: string) => path.resolve(process.env.SBO_DATA ?? "../data", name);
const file = <T>(name: string) => JSON.parse(fs.readFileSync(data(name), "utf8")) as T;

export const reports = fs
  .readdirSync(data("reports"))
  .sort()
  .map((name) => file<Report>(`reports/${name}`))
  .filter((r) => r.state === "published");
/** The films the cinemas have announced. */
export const { films: upcoming, checked: listed } = file<{ checked: string; films: Coming[] }>("upcoming.json");
export const first = reports[0],
  latest = reports.at(-1)!;
export const reportOf = new Map(reports.map((r) => [r.end_date, r]));
type Week = { end_date: string; month: string; ordinal: number; report: boolean; pending?: boolean };
/** Every report week from the first report to the newest, and those of them with no report on the Commission's pages. */
export const weeks = file<Week[]>("weeks.json").filter((w) => w.end_date <= latest.end_date);
/** How many report weeks a month has: those listed under it and, in the newest month, one for each Wednesday to come. */
export const slots = (key: string) =>
  weeks.filter((w) => w.month === key).length +
  (key === latest.month ? Array.from({ length: 5 }, (_, i) => addDays(latest.end_date, 4 + 7 * i)).filter((wednesday) => wednesday.startsWith(key)).length : 0);
export const silent = weeks.filter((w) => !w.report && !w.pending).map((w) => w.end_date);
const sources = file<Record<string, { urls: string[]; available: boolean | null; last_checked: string | null }>>("sources.json");
export const lastChecked = Object.values(sources)
  .map((s) => s.last_checked ?? "")
  .sort()
  .at(-1)!;
/** The address of the image a value was read from, or null when it is no longer online. */
export const sourceOf = (r: Report, f: Field<unknown>) => {
  const { urls = [], available } = sources[r.sources.find((s) => s.id === f.chosen)!.sha256] ?? {};
  return available === false ? null : (urls[0] ?? null);
};

/** A run: a film's rows in the reports, oldest first. */
export type Row = { end: string; report: Report; entry: Entry };
export type Run = { id: string; film: Film; rows: Row[]; last: Row };
const rowsOf = Map.groupBy(
  reports.flatMap((report) => report.entries.map((entry): Row => ({ end: report.end_date, report, entry }))),
  (row) => row.entry.run_id,
);
const films = Object.values(file<Record<string, Film>>("films.json"));
export const runs = films.flatMap((film) =>
  film.runs.flatMap(({ id }): Run[] => {
    const rows = rowsOf.get(id);
    return rows ? [{ id, film, rows, last: rows.at(-1)! }] : [];
  }),
);
export const runsOf = Map.groupBy(runs, (run) => run.film.id);
/** One run a film: its newest, which the films list shows. */
export const newest = [...runsOf.values()].map((all) => all.at(-1)!);
export const title = (film: Film, lang: Lang) => (lang === "ar" ? (film.title_ar ?? film.title_latin) : (film.title_latin ?? film.title_ar))!;
/** A film's country: the one its newest row prints. */
export const countryOf = (film: Film) =>
  runsOf
    .get(film.id)!
    .flatMap((run) => run.rows)
    .findLast(({ entry }) => entry.country.value)?.entry.country.value ?? null;
export const weekOfRun = (run: Run, n: number) => run.rows.find(({ entry }) => entry.weeks_in_release.value === n);
export const isWeekAfter = (a: Row, b: Row) => addDays(a.end, 7) === b.end;
export const revenue = ({ entry }: Row) => entry.week_revenue.value!,
  tickets = ({ entry }: Row) => entry.week_tickets.value!;
export const highest = <T>(all: T[], of: (one: T) => number) => all.reduce((best, one) => (of(one) > of(best) ? one : best));
export const total = (all: number[]) => all.reduce((a, b) => a + b, 0);
/** A figure's share of the printed whole that holds it. */
export const partOf = (part: Fig, whole: Fig) => share(part, { value: whole.value - part.value, precision: whole.precision + part.precision });

/** A run's benchmark figures, by the words the FAQ gives them; undefined where the reports cannot tell. */
export function shape(run: Run) {
  const { rows, last } = run,
    opened = weekOfRun(run, 1),
    two = weekOfRun(run, 2),
    three = weekOfRun(run, 3);
  const shares = rows.map((row) => ({ row, ...over(fig(row.entry.week_revenue), fig(row.report.revenue)) }));
  const paid = rows.filter((row) => revenue(row) && tickets(row));
  return {
    opened,
    two,
    three,
    best: highest(rows, revenue),
    rank: Math.min(...rows.map(({ entry }) => entry.rank)),
    weeks: rows.length,
    total: last.entry.cum_revenue.value!,
    tickets: last.entry.cum_tickets.value!,
    w2: two && revenue(two),
    hold: two && three && isWeekAfter(two, three) ? revenue(three) / revenue(two) : undefined,
    // the rounding may hide that another week was the best: every week's bounds count
    peak: { ...highest(shares, (one) => one.value), low: Math.max(...shares.map((one) => one.low)), high: Math.max(...shares.map((one) => one.high)) },
    price: total(paid.map(revenue)) / total(paid.map(tickets)),
    paid,
  };
}

/** All cinema revenue by country over the 12 months that end with `month`: Saudi films first, then each country with a
 *  colour of its own, then the rest of the top 10 ("XX") and the films outside it, whose country no report gives ("NA"). */
export function byCountry(end: string, month = reportOf.get(end)!.month) {
  const [year, last] = month.split("-").map(Number);
  const own = (code: string | null) => (code && code in COUNTRY_COLOR ? code : "XX");
  const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(year, last - 12 + i, 1)).toISOString().slice(0, 7)).map((key) => {
    const held = reports.filter((r) => r.month === key && r.end_date <= end),
      entries = held.flatMap((r) => r.entries),
      made = (some: Entry[]) => total(some.map((e) => e.week_revenue.value!)),
      whole = total(held.map((r) => r.revenue.value!));
    return { key, held, whole, of: (code: string) => (code === "NA" ? whole - made(entries) : made(entries.filter((e) => own(e.country.value) === code))) };
  });
  const all = (code: string) => total(months.map((m) => m.of(code)));
  const others = Object.keys(COUNTRY_COLOR)
    .filter((code) => code !== "SA" && all(code))
    .sort((a, b) => all(b) - all(a));
  return { months, all, codes: ["SA", ...others, "XX", "NA"], everything: total(months.map((m) => m.whole)) };
}

/** What byCountry takes for the 12 months before the newest: up to the same report week a year earlier, its month whole. */
export const yearBefore = (): [end: string, month: string] => [
  reports.findLast((r) => r.end_date <= addDays(latest.end_date, -357))!.end_date,
  `${+latest.month.slice(0, 4) - 1}${latest.month.slice(4)}`,
];

/** A run's weeks in the top 10 are a floor when a week it may have been there has no report. */
export const isFloor = ({ rows, last }: Run) => {
  const opened = addDays(rows[0].end, -7 * (rows[0].entry.weeks_in_release.value! - 1));
  for (let end = opened; end <= addDays(last.end, 7) && end <= latest.end_date; end = addDays(end, 7)) if (!reportOf.has(end)) return true;
  return false;
};

// ---- marks. A value is named as review.json names it: a report's week and "revenue" or "entries/3/week_revenue".
type Value = [end: string, path: string];
export const at = (row: Row, name: (typeof ENTRY)[number]): Value => [row.end, `entries/${row.entry.rank}/${name}`];
export const open = file<{ open: Open[] }>("review.json").open.filter((o) => reportOf.has(o.report));
const doubts = Map.groupBy(spread(open), (o) => `${o.report} ${o.path}`);
const settled = new Map(reports.flatMap((r) => [...settledIn(r)].map(([p, how]) => [`${r.end_date} ${p}`, how] as const)));
const field = ([end, p]: Value) => {
  const report = reportOf.get(end)!,
    [name, rank, inner] = p.split("/");
  return name === "entries"
    ? report.entries.find((e) => e.rank === +rank)?.[inner as "week_revenue"]
    : (report[name as "revenue"] as Field<number> | undefined);
};
/** The marks of a figure that rests on `values`, as documents.ts reads them off a page: one red and one grey for all, an
 *  amber one for each misprint. */
export function marks(values: Value[], lang: Lang): string[] {
  const kinds = new Set(values.flatMap(([end, p]) => doubts.get(`${end} ${p}`) ?? []).map((o) => o.kind));
  const how = values.flatMap(([end, p]) => settled.get(`${end} ${p}`) ?? []);
  const misprints = values.map(field).filter((f) => f && howDecided(f) === "fixed");
  return [
    ...(kinds.size ? [redMark("", [...kinds], lang)] : []),
    ...misprints.map((f) => amberMark("", f!.printed[f!.chosen], lang)),
    ...(how.length ? [greyMark("", how, lang)] : []),
  ].map(({ tone, head, lines }) => `${tone}: ${head}: ${[...new Set(lines)].join(" ")}`);
}
/** Text with the marks behind it, in one string. */
export const marked = (text: string, values: Value[], lang: Lang) => [text, ...marks(values, lang)].join(" | ");
/** One value of a report as a page prints it. */
export const figure = (value: Value, lang: Lang, money = false) => {
  const { value: v, precision } = field(value)!;
  return marked((money ? sar : num)(v!, lang, precision), [value], lang);
};
/** Every value a report week marks, by its path; "" and "label" are the week's own. */
const markedPaths = (end: string) => [...new Set([...doubts.keys(), ...settled.keys()].filter((k) => k.startsWith(end)).map((k) => k.slice(11)))];
/** The doubts of a week that belong to no figure of it (its dates, its label): its name carries them. */
export const onItsName = (end: string) =>
  markedPaths(end)
    .filter((p) => !(MARKET as readonly string[]).includes(p) && !p.startsWith("entries/"))
    .map((p): Value => [end, p]);
/** Every value of a top-10 row that carries a mark of a colour, newest first. */
export const valuesMarked = (tone: "red" | "amber" | "grey") => {
  const rows = [...rowsOf.values()].flat(),
    all = rows.flatMap((row) => ENTRY.map((name) => at(row, name)));
  return all.filter((value) => marks([value], "en").some((mark) => mark.startsWith(tone))).sort(([a], [b]) => b.localeCompare(a));
};

const WAY = {
  time: { up: ["up", "ارتفاع"], down: ["down", "انخفاض"] },
  films: { up: ["higher", "أعلى"], down: ["lower", "أقل"] },
};
/** A change as documents.ts reads it: its direction, what is seen of it and what a screen reader says of it. Between two
 *  weeks a figure goes up or down; between two `films` it is higher or lower. */
export function moved(now: Fig | Bounds | Field<number>, before: Fig | Bounds | Field<number>, lang: Lang, label = "", between: keyof typeof WAY = "time") {
  const plain = (f: Fig | Bounds | Field<number>) => ("chosen" in f ? fig(f) : f),
    c = change(plain(now), plain(before)),
    why = changeWhy(c, lang),
    side = lang === "ar" ? 1 : 0,
    way = c.kind === "up" || c.kind === "down" ? WAY[between][c.kind][side] : "≈";
  const head = between === "films" && way !== "≈" ? why?.head.replace(CHANGE_WORD[c.kind][side], way.replace(/^./, (a) => a.toUpperCase())) : why?.head;
  return [c.kind, `${why ? way : pct(c.pct!, lang)} ${label}`.trim(), why ? `${head} ${label}`.trim() : CHANGE_WORD[c.kind][side]].join(" | ");
}
