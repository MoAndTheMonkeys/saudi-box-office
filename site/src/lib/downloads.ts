// The public downloads: published records only, English column names, ISO dates, a value and its precision,
// and the source of every row. CSV files start with a byte-order mark so Excel opens the Arabic correctly.
import { latest, allFilms, byEnd, corrections, filmRuns, films, manifest, misprint, openMarks, reports, rowAlarms, sourceLink, outsideTitles, titleSource, type Entry, type Field, type Film, type Report } from "./data";
import { ENTRY, MARKET } from "./decided";
import { publicReason } from "./reasons";
import { doubt, why } from "./why";
import { count, weekRange } from "./fmt";

export const SCHEMA_VERSION = 2;
const titles = outsideTitles["elcinema.com"] ?? 0;
export const CREDIT = `SBO Saudi Box Office transcribed the figures from the Saudi Film Commission’s weekly reports. SBO is an independent site (sbo.moandthemonkeys.com). ${titles} English film titles come from elCinema.com.`;
export const CREDIT_AR = `نقل موقع SBO المستقل الأرقام من تقارير هيئة الأفلام الأسبوعية، وأخذ العناوين الإنجليزية لـ${count(titles, "film", "ar")} من elCinema.com.`;
export const TITLE_TERMS = "English titles from elCinema.com are for non-commercial use only with full credit to elCinema.com.";
export const LICENCE = `Figures are offered under CC BY 4.0. ${TITLE_TERMS}`;
export const TITLE_TERMS_AR = "عناوين الأفلام الإنجليزية المأخوذة من elCinema.com متاحة للاستخدام غير التجاري فقط مع ذكر المصدر كاملًا.";
export const LICENCE_AR = `الأرقام متاحة بترخيص CC BY 4.0. ${TITLE_TERMS_AR}`;
export const LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/";
const figureTerms = "CC BY 4.0";
const titleTerms = "elCinema.com · non-commercial use with full credit · استخدام غير تجاري مع ذكر المصدر كاملًا";
const titleCredit = (f: Film) => {
  const host = titleSource(f);
  return host === "elcinema.com" ? titleTerms : host;
};
const cite = (end: string) => `Saudi Film Commission weekly report, ${weekRange(end, "en")}`;
const cell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const csv = (head: string[], rows: unknown[][]) => "﻿" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
export const csvResponse = (body: string) => new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8" } });

export function reportRows() {
  return reports.map((r) => {
    const s = sourceLink(r);
    return [r.end_date, r.start, r.month, r.ordinal, r.revenue.value, r.revenue.precision, r.tickets.value, r.tickets.precision, r.films_screened.value,
      r.sources.map((x) => x.lang).join("+"), cite(r.end_date), s.url ?? "", s.available, figureTerms];
  });
}
export const REPORT_HEAD = ["week_end", "week_start", "label_month", "week_of_month", "market_revenue_sar", "market_revenue_precision", "market_tickets", "market_tickets_precision",
  "films_screened", "editions", "source_citation", "source_url", "source_online", "figures_licence"];

const NOTED = [["weeks_in_release", "week_in_release"], ["week_revenue", "week_revenue_sar"], ["week_tickets", "week_tickets"], ["cum_revenue", "total_revenue_sar"], ["cum_tickets", "total_tickets"]] as const;
/** Keep the original print alongside the reason for a corrected value. */
const notes = (end: string, e: Entry) => NOTED.map(([k, col]) => ({ k, col, m: misprint(e[k]) })).filter((x) => x.m)
  .map(({ k, col, m }) => `${col}: the report prints "${m!.printed}". ${publicReason(`${end}/entries/${e.rank}/${k}`, true, e[k].public)[0]}`);
/** "not verified: ..." for each check a row of the top 10 failed. */
const doubts = (end: string, rank: number) => [...new Set(rowAlarms(end, rank))].map((k) => `${doubt([k], "en").toLowerCase()}: ${why(k, "en")}`);

export function entryRows() {
  return reports.flatMap((r) => r.entries.map((e) => {
    const s = sourceLink(r, e.week_revenue.chosen);
    const f = allFilms[e.film_id];
    const checked = r.checks.filter(c => c.status === "accepted" && c.rule.startsWith("price_") && c.path.startsWith(`entries/${e.rank}/`))
      .map(c => `Checked and kept (${c.rule === "price_week" ? "weekly figures" : "totals"}). ${publicReason(`${r.end_date}/${c.rule}/${c.path}`, false, c.public)[0]}`);
    return [r.end_date, e.rank, e.film_id, e.run_id, f?.title_ar ?? "", f?.title_latin ?? "", e.title.value, e.country.value, e.rating.value ?? "", e.weeks_in_release.value,
      e.week_revenue.value, e.week_revenue.precision, e.week_tickets.value, e.week_tickets.precision, e.cum_revenue.value, e.cum_revenue.precision, e.cum_tickets.value, e.cum_tickets.precision,
      cite(r.end_date), s.url ?? "", figureTerms, titleCredit(f), [...notes(r.end_date, e), ...doubts(r.end_date, e.rank), ...checked].join(" | ")];
  }));
}
export const ENTRY_HEAD = ["week_end", "rank", "film_id", "run_id", "title_ar", "title_latin", "title_printed", "country", "rating", "week_in_release",
  "week_revenue_sar", "week_revenue_precision", "week_tickets", "week_tickets_precision", "total_revenue_sar", "total_revenue_precision", "total_tickets", "total_tickets_precision",
  "source_citation", "source_url", "figures_licence", "title_latin_credit", "note"];

export function filmRows() {
  return films.flatMap((f) => filmRuns(f).map((run, i) => {
    const last = run.rows[run.rows.length - 1];
    const issues = openMarks.filter(o => o.report === last.end && o.path.startsWith(`entries/${last.entry.rank}/cum_`));
    const warning = (key: "cum_revenue" | "cum_tickets") => {
      const field = last.entry[key];
      const reasons = issues.filter(o => o.path.endsWith("/" + key)).map(o => why(o.kind, "en"));
      if (field.status === "reviewed") reasons.push(publicReason(`${last.end}/entries/${last.entry.rank}/${key}`, !!misprint(field), field.public)[0]);
      return reasons.join(" | ");
    };
    return [f.id, run.id, i + 1, f.title_ar ?? "", f.title_latin ?? "", f.country, run.rows[0].end, last.end, run.rows.length, Math.min(...run.rows.map((x) => x.entry.rank)),
      last.entry.cum_revenue.value, last.entry.cum_revenue.precision, last.entry.cum_tickets.value, last.entry.cum_tickets.precision, cite(last.end), figureTerms, titleCredit(f), last.end < latest.end_date, warning("cum_revenue"), warning("cum_tickets")];
  }));
}
export const FILM_HEAD = ["film_id", "run_id", "run_number", "title_ar", "title_latin", "country", "first_week_end", "last_week_end", "weeks_in_top10", "best_rank",
  "total_so_far_revenue_sar", "total_so_far_revenue_precision", "total_so_far_tickets", "total_so_far_tickets_precision", "total_source_citation", "figures_licence", "title_latin_credit", "totals_are_lower_bounds", "total_revenue_warning", "total_tickets_warning"];

// Only publish fields a download uses. Raw readings, audit records and internal check messages stay in the repository.
function publicField(f: Field<unknown>, key: string) {
  const { value, precision, printed, chosen, status, set } = f;
  const [note, note_ar] = f.note ? publicReason(key, !!misprint(f), f.public) : [];
  return { value, precision, printed, chosen, status, set, note, note_ar };
}

function publicReport(r: Report) {
  const { end_date, start, month, ordinal, label_ar, label_en, state } = r;
  return {
    end_date, start, month, ordinal, label_ar, label_en, state,
    ...Object.fromEntries(MARKET.map((k) => [k, publicField(r[k], `${end_date}/${k}`)])),
    entries: r.entries.map((e) => ({
      rank: e.rank, film_id: e.film_id, run_id: e.run_id, first_reported_week: e.first_reported_week,
      ...Object.fromEntries(ENTRY.map((k) => [k, publicField(e[k], `${end_date}/entries/${e.rank}/${k}`)])),
    })),
    accepted: r.checks.filter((c) => c.status === "accepted" && c.note).map(({ rule, path, public: explanation }) => {
      const [note, note_ar] = publicReason(`${end_date}/${rule}/${path}`, false, explanation);
      return { rule, path, note, note_ar };
    }),
    sources: r.sources.map((s) => ({ ...s, url: manifest[s.sha256]?.urls?.[0] ?? null, online: manifest[s.sha256]?.available ?? null, citation: cite(end_date) })),
  };
}

export function fullJson() {
  return {
    schema_version: SCHEMA_VERSION, credit: CREDIT, credit_ar: CREDIT_AR, licence_note: LICENCE, licence_note_ar: LICENCE_AR, licence_url: LICENCE_URL,
    reports: reports.map(publicReport),
    // a film's history is built from the reports in this file only, so nothing from an unpublished report leaks through it
    films: films.map((f) => {
      const runs = filmRuns(f);
      const rows = runs.flatMap((r) => r.rows);
      return { id: f.id, title_ar: f.title_ar, title_latin: f.title_latin, title_latin_credit: titleCredit(f), country: rows[rows.length - 1].entry.country.value,
        countries: [...new Set(rows.map((x) => x.entry.country.value))].sort(),
        runs: runs.map((r) => ({ id: r.id, first: r.rows[0].end, last: r.rows[r.rows.length - 1].end, weeks: r.rows.map((x) => x.end) })) };
    }),
    corrections,
    // numbers that failed a check and are shown with a red mark on the site: a ticket price's check on both its halves,
    // each naming the value the one check is recorded on
    unverified: openMarks.filter((u) => byEnd.has(u.report)).map((u) => ({ report: u.report, path: u.path, recorded_on: u.of, check: u.kind, doubt: doubt([u.kind], "en"), reason: why(u.kind, "en"), reason_ar: why(u.kind, "ar") })),
  };
}
