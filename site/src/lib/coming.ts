// Coming soon (docs/adr/0006): the films Saudi cinemas announce, by the first date a cinema gives. The dates are the
// cinemas' own and can move; they are the one thing on the site that no Commission report prints.
import { read } from "./data";
import { addDays, type Lang } from "./fmt";

export const CHAINS = { muvi: ["Muvi", "موفي"], empire: ["Empire", "إمباير"] } as const;
export type Chain = keyof typeof CHAINS;
export type Coming = {
  id: string; title_latin: string; title_ar: string | null; arabic: boolean; country: string | null; runtime: number | null; rating: string | null;
  trailer: string | null; poster: string | null; dates: Partial<Record<Chain, string>>;
};
const list = read<{ checked: string; films: Coming[] }>("upcoming.json", { checked: "", films: [] });
export const checked = list.checked;
export const opens = (film: Coming) => Object.values(film.dates).sort()[0];
/** An Arabic film's own title on an Arabic page. The cinemas also spell foreign titles in Arabic letters; the site shows those in Latin, as its reports do. */
export const comingTitle = (film: Coming, lang: Lang) => (lang === "ar" && film.arabic && film.title_ar) || film.title_latin;
/** The last date any cinema gives, when they do not agree. */
export const orLater = (film: Coming) => { const last = Object.values(film.dates).sort().at(-1)!; return last === opens(film) ? null : last; };
export const coming = list.films;
/** The Saturday that ends the box office week a date falls in: films of one week are rivals in one report. */
const weekEnd = (iso: string) => addDays(iso, 6 - new Date(`${iso}T12:00:00Z`).getUTCDay());
export const byWeek = [...Map.groupBy(coming, (film) => weekEnd(opens(film)))];
