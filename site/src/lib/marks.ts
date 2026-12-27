// Every mark the values of the reports carry, in the page's language.
import { alarms, fieldAt, misprint, settledOn } from "./data";
import type { Lang } from "./fmt";
import { amberMark, greyMark, redMark, type Mark } from "./why";

/** The report values a figure rests on: a report, where in it they are, and their names there, as review.json has them. */
export type Basis = [report: { end: string; at: string }, fields: string[]][];
/** One red mark and one grey for all the values, and an amber one for each printed otherwise. */
export function marksFrom(lang: Lang, basis: Basis): Mark[] {
  const all = basis.flatMap(([{ end, at }, fields]) => fields.map((field) => [end, at + field] as const));
  const name = [...new Set(all.map(([, path]) => path))].join(" ");
  const kinds = [...new Set(all.flatMap(([end, path]) => alarms(end, path)).map((o) => o.kind))];
  const printed = all.flatMap(([end, path]) => { const f = fieldAt(end, path), m = f && misprint(f); return m ? [amberMark(path, m.printed, lang)] : []; });
  const settled = [...new Map(all.flatMap(([end, path]) => settledOn(end, path)).map((s) => [s.how + s.reason[0], s])).values()];
  return [...(kinds.length ? [redMark(name, kinds, lang)] : []), ...printed, ...(settled.length ? [greyMark(name, settled, lang)] : [])];
}
export const marksOf = (lang: Lang, end: string, paths: string[]) => marksFrom(lang, [[{ end, at: "" }, paths]]);
