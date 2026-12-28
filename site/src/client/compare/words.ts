// The markup Compare writes for a figure, its marks, the reports it comes from and a film.
import { day, sar, num, t, weekRange, countryName, type Change, type Fig, type Lang } from "../../lib/fmt.ts";
import { deltaHtml, esc, markHtml } from "../../lib/markup.ts";
import { amberMark, greyMark, redMark } from "../../lib/why.ts";
import { type Figure, type Marked, type Row, type Run } from "./run.ts";

export const lang: Lang = document.documentElement.lang === "ar" ? "ar" : "en";
export const say = (en: string, ar: string) => t(lang, en, ar);
export const title = (run: Run) => (lang === "ar" ? run.ar ?? run.en : run.en ?? run.ar) ?? run.film;
export const name = (run: Run) => `<bdi>${esc(title(run))}</bdi>`;
export const amount = (f: Fig, of: Figure) => (of.endsWith("revenue") ? sar : num)(f.value, lang, f.precision);
export const plus = '<sup class="plus">+</sup>';

let boxes = 0;
const box = () => `cmp${++boxes}`;
/** The marks of a figure taken from one or more values: one red and one grey for all, an amber one for each misprint. */
export function marks(from: [Marked, string[]][]): string {
  const found = from.flatMap(([row, fields]) => fields.flatMap((field) => (row.marks[field] ? [{ path: row.at + field, ...row.marks[field] }] : [])));
  const kinds = [...new Set(found.flatMap((m) => m.open ?? []))];
  // the two halves of a ticket price are settled for one reason
  const settled = [...new Map(found.flatMap((m) => m.settled ?? []).map((s) => [s.reason[0], s])).values()];
  const path = found.map((m) => m.path).join(" ");
  return [
    ...(kinds.length ? [redMark(path, kinds, lang)] : []),
    ...found.flatMap((m) => (m.printed === undefined ? [] : [amberMark(m.path, m.printed, lang)])),
    ...(settled.length ? [greyMark(path, settled, lang)] : []),
  ].map((mark) => markHtml(mark, box())).join("");
}
/** A film's figure at a week stands where the printed week counter puts it, so a doubt about the counter marks it too. */
export const placed = (row: Row, of: Figure) => marks([[row, [of, "weeks_in_release", "row"]]]);
export const delta = (c: Change | null) => (c ? deltaHtml(c, lang, box(), "", true) : "");

/** Report weeks by their last day, each a link to its week page. A month and a year are written once, after the last
 *  day that shares them, unless another month stands before: "13 · 20 Jun 2026", or as a span "6 Jun – 25 Jul 2026". */
export function dates(ends: string[], span = false): string {
  const list = [...new Set(ends)].sort().filter((_, i, all) => !span || !i || i === all.length - 1);
  return list.map((end, i) => {
    const next = list[i + 1] ?? "", month = end.slice(0, 7), alone = i > 0 && !list[i - 1].startsWith(month), sameYear = next.slice(0, 4) === end.slice(0, 4);
    const text = next.startsWith(month) && !alone ? String(Number(end.slice(8))) : day(end, lang, !sameYear);
    return `<a href="/${lang}/week/${end}/" aria-label="${weekRange(end, lang)}"><bdi>${text}</bdi></a>`;
  }).join(span ? "\u00a0– " : "\u00a0· ");
}

export const poster = (run: Run) =>
  `<span class="pbox"><span aria-hidden="true" dir="auto">${esc(title(run))}</span>${run.poster ? `<img src="${esc(run.poster)}" alt="" loading="lazy" decoding="async">` : ""}</span>`;
export const country = (code: string) =>
  `<span class="ctry${code === "SA" ? " sa" : ""}"><img class="flag" src="/flags/${code.toLowerCase()}.svg" alt="" width="16" height="12">${countryName(code, lang)}</span>`;
