// The release calendar (docs/adr/0006): the films Saudi cinemas announce, by the first date a cinema gives. The dates are the
// cinemas' own and can move; they are the one thing on the site that no Commission report prints.
import { latest, read } from "./data";
import { addDays, t, type Lang } from "./fmt";

export const CHAINS = { muvi: ["Muvi", "موفي"], vox: ["VOX", "ڤوكس"], empire: ["Empire", "إمباير"] } as const;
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
/** The Saturday that ends the box office week a date falls in: films of one week are rivals in one report. */
const weekEnd = (iso: string) => addDays(iso, 6 - new Date(`${iso}T12:00:00Z`).getUTCDay());
/** The last day whose films have opened for certain: the day the lists were read or, when they could not be read since, the
 *  end of the newest report. */
const passed = checked > latest.end_date ? checked : latest.end_date, running = weekEnd(passed), thursday = addDays(running, -2);
export const coming = list.films.filter((film) => opens(film) > passed);
/** The running week once its Thursday, when films open, has passed: only the films still to open are left in it. */
export const begun = passed >= thursday ? running : null;
/** The calendar opens on the running week, or on the next when nothing is left to open in a week that has begun. */
const first = begun && !coming.some((film) => weekEnd(opens(film)) === running) ? addDays(running, 7) : running;
const byWeek = Map.groupBy(coming, (film) => weekEnd(opens(film)));
const HORIZON = 12; // weeks after this one: further ahead the cinemas have dated almost nothing
export type Ahead = { end: string; films: Coming[] };
const last = [...byWeek.keys()].filter((end) => end <= addDays(first, 7 * HORIZON)).at(-1) ?? first;
/** Every box office week from the first to the last dated within the horizon, the empty ones too. */
export const calendar: Ahead[] = [];
for (let end = first; end && end <= last; end = addDays(end, 7)) calendar.push({ end, films: byWeek.get(end) ?? [] });
export const later = coming.filter((film) => weekEnd(opens(film)) > last);

const hijri = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { day: "numeric", month: "numeric", timeZone: "UTC" });
/** The season a week falls in, by the Umm al-Qura calendar: calculated ahead, so the sighting of the moon can move it a day. */
export function season(end: string, lang: Lang): string | null {
  const days = Array.from({ length: 7 }, (_, i) => {
    const parts = hijri.formatToParts(new Date(`${addDays(end, -i)}T00:00:00Z`)), of = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    return { month: of("month"), day: of("day") };
  });
  if (days.some(({ month, day }) => month === 10 && day <= 3)) return t(lang, "Eid al-Fitr", "عيد الفطر");
  if (days.some(({ month, day }) => month === 12 && day >= 10 && day <= 13)) return t(lang, "Eid al-Adha", "عيد الأضحى");
  return days.some(({ month }) => month === 9) ? t(lang, "Ramadan", "رمضان") : null;
}
