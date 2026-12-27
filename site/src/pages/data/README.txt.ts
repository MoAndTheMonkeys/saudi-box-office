import { CREDIT, CREDIT_AR, LICENCE, LICENCE_AR, LICENCE_URL, ENTRY_HEAD, FILM_HEAD, REPORT_HEAD, SCHEMA_VERSION } from "../../lib/downloads";
const text = `SBO Saudi Box Office: data downloads (schema version ${SCHEMA_VERSION})

${CREDIT}
${CREDIT_AR}

${LICENCE}
${LICENCE_AR}
${LICENCE_URL}

The title_latin_credit column identifies titles from elCinema.com in films.csv and entries.csv.
In sbo.json the same credit is on each film. Reviewed fields and accepted checks include the reason
in English (note) and Arabic (note_ar). The original printed text stays in printed.

Every figure is a transcription of what the Commission printed, with the rounding unit it was printed at ("precision":
20.1M is 20,100,000 with precision 100,000). Totals are the Commission's cumulative figures for a film's run, and stop
when the film leaves the top 10. Country is the flag printed on the film's card. Dates are ISO (YYYY-MM-DD); a report
week runs Sunday to Saturday and is named by the Saturday it ends on. Only published reports are included.

Where the Commission printed a figure that its own report contradicts (a wrong unit, for example), the value is set
with a written reason and the printed text is kept: the "note" column of entries.csv says what was printed, and sbo.json carries both.
A number that failed one of our checks is still given, and is marked: the "note" column of entries.csv says
"not verified" (we are not sure what the report prints) or "unusual ticket price" (a pair that needs investigation) or "does not add up" (the print contradicts the film's other
figures) with the reason, sbo.json lists each one under "unverified", and the site shows a red mark beside it. A check
on a ticket price doubts both the revenue and the tickets, so "unverified" lists it on both; "recorded_on" names the
one value a check is recorded on, so one check is one report, check and recorded_on.
An unusual ticket price flags the pair of figures to check. A reviewed price kept as printed has a Checked and kept note in entries.csv.
Changes made to a figure after it was published are listed in sbo.json under "corrections" with a count in the FAQ.
In films.csv, totals_are_lower_bounds marks a run absent from the latest top 10. Review total_revenue_warning
and total_tickets_warning before quoting its totals.

reports.csv   one row per report: ${REPORT_HEAD.join(", ")}
entries.csv   one row per film per report: ${ENTRY_HEAD.join(", ")}
films.csv     one row per run of a film: ${FILM_HEAD.join(", ")}
sbo.json      everything, with what each source printed for every value

The CSV files are UTF-8 with a byte-order mark, so Excel opens the Arabic correctly.
`;
export const GET = () => new Response(text, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
