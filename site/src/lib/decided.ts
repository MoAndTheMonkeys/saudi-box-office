// How a decision settled a reviewed value, read from the field pipeline/sbo/report.py build_field() writes: the
// text each reader read ("<source>.<a|b>"), the chosen edition's print, and the text the decision set. Pure, so
// tests/decided.test.ts can give it values and reports the real data does not hold.
// The extension is written out: node --test, which runs tests/*.test.ts, resolves only a full file name.
import { publicReason } from "./reasons.ts";
import { spread } from "./checks.ts";

type Reviewed = { status: string; set?: string; chosen: string; printed: Record<string, string>; readings?: Record<string, string>; public?: [string, string]; note?: string };

/** "chose": the decision set one of the readings of an edition whose readers differed; "misread": it set what the report
 *  prints where its readers misread it, alike or each their own way (an auditor's reading, say); "fixed": it set a value
 *  other than the print, and its reason says the Commission printed it so (the amber mark); "confirmed": it kept the
 *  print. Null for a value no decision touched. */
export function howDecided(f: Reviewed): "chose" | "misread" | "fixed" | "confirmed" | null {
  if (f.status !== "reviewed" || f.set == null) return null;
  // readers are compared within an edition, as the reconciler compares titles: two editions print a title in two languages
  const bySource = new Map<string, Set<string>>();
  for (const [k, text] of Object.entries(f.readings ?? {})) bySource.set(k.split(".")[0], (bySource.get(k.split(".")[0]) ?? new Set<string>()).add(text.trim()));
  if ([...bySource.values()].some((texts) => texts.size > 1 && texts.has(f.set!.trim()))) return "chose";
  // the print of the edition the value is read from, which sbo decide set takes from the edition whose readers both
  // read the value where the editions print it differently. "" is a print too: a rating the readers read as not
  // printed, which no reason ends with once trimmed, so it is never a misprint (decide set says to leave the ending out)
  const printed = f.printed[f.chosen];
  if (printed == null || printed === f.set) return "confirmed";
  // the field holds what the readers read, so only the reason tells a misprint from a misreading: the runbook ends a
  // misprint's reason with "Printed: <the printed text>" (docs/weekly-run.md, step 4), and sbo decide set refuses a
  // reason that names a print any other way (tests/misprint-reasons.json holds the two to the same reasons)
  return f.note?.trimEnd().endsWith(`Printed: ${printed}`) ? "fixed" : "misread";
}

/** A value a decision settled, with the reason it recorded: a failed check it accepted or a value
 *  it kept as the readers read it ("kept"), a reading it chose where the readers differed ("chose"), or what the report
 *  prints, set where the readers misread it ("misread"). Each is shown with a grey mark; a figure the Commission printed
 *  otherwise has the amber one. */
export type Settled = { how: "kept" | "chose" | "misread"; reason: readonly [string, string] };
/** The values of a report, as its file holds them: the market's, and each top-10 row's. */
export const MARKET = ["revenue", "tickets", "films_screened"] as const;
export const ENTRY = ["title", "weeks_in_release", "country", "rating", "week_revenue", "week_tickets", "cum_revenue", "cum_tickets"] as const;
/** A report as its file holds it (pipeline/sbo/report.py build_report): its checks and the values a decision may touch. */
type Decided = Record<(typeof MARKET)[number], Reviewed> & {
  end_date: string; checks?: { rule: string; path: string; status: string; public?: [string, string]; note?: string }[]; entries: ({ rank: number } & Record<(typeof ENTRY)[number], Reviewed>)[];
};

/** What decisions settled on the values of one report, by path (as in review.json): an accepted check on each value it
 *  doubts, as its red mark was (checks.ts), so a ticket price on both halves of the row. */
export function settledIn(r: Decided): Map<string, Settled[]> {
  const out = new Map<string, Settled[]>();
  const add = (p: string, s: Settled) => out.set(p, [...(out.get(p) ?? []), s]);
  for (const c of r.checks ?? []) if (c.status === "accepted" && c.note) {
    const s: Settled = { how: "kept", reason: publicReason(`${r.end_date}/${c.rule}/${c.path}`, false, c.public) };
    for (const o of spread([{ report: r.end_date, path: c.path, kind: c.rule }])) add(o.path, s);
  }
  const fields: [string, Reviewed][] = [...MARKET.map((k): [string, Reviewed] => [k, r[k]]), ...r.entries.flatMap((e) => ENTRY.map((k): [string, Reviewed] => [`entries/${e.rank}/${k}`, e[k]]))];
  for (const [p, f] of fields) {
    const how = howDecided(f);
    if (how && how !== "fixed" && f.note) add(p, { how: how === "confirmed" ? "kept" : how, reason: publicReason(`${r.end_date}/${p}`, false, f.public) });
  }
  return out;
}
