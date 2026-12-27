// What a comparison shows, and its address: f names the judged film, vs its rivals, m=tix reads tickets, k=wk each week
// on its own, w the week of run. Every link shared since the first Compare opens its films.
import type { Figure } from "./run.ts";

/** `films`: the judged one first. `week`: null reads the latest week the films share. */
export type View = { films: string[]; tickets: boolean; weekly: boolean; week: number | null };
export const MOST = 5;

export const NEW: View = { films: [], tickets: false, weekly: false, week: null };
export const figureOf = (view: View): Figure => `${view.weekly ? "week" : "cum"}_${view.tickets ? "tickets" : "revenue"}`;

export function readView(search: string, known: (id: string) => boolean): View {
  const q = new URLSearchParams(search), week = q.get("w") ?? "";
  const films = [...new Set([q.get("f") ?? "", ...(q.get("vs") ?? "").split(",")])].filter(known).slice(0, MOST);
  return { films, tickets: q.get("m") === "tix", weekly: q.get("k") === "wk", week: /^\d+$/.test(week) ? Number(week) : null };
}
export function writeView({ films: [judged, ...rivals], tickets, weekly, week }: View): string {
  if (!judged) return "";
  const q = new URLSearchParams({ f: judged });
  if (rivals.length) q.set("vs", rivals.join(","));
  if (tickets) q.set("m", "tix");
  if (weekly) q.set("k", "wk");
  if (week) q.set("w", String(week));
  return `?${q}`;
}

/** The films list was a part of Compare: a link to it, with its search, order and filters, leads there now. */
const LIST = ["board", "find", "year", "country", "rating", "now", "sort", "dir"];
export function listLink(search: string): string | null {
  const q = new URLSearchParams(search);
  if (!LIST.some((name) => q.has(name))) return null;
  q.delete("board");
  return q.toString();
}

// A new line-up is read afresh at the latest week its films share. A new judged film keeps the week.
export const add = (view: View, id: string): View => (view.films.includes(id) || view.films.length === MOST ? view : { ...view, films: [...view.films, id], week: null });
export const remove = (view: View, id: string): View => {
  const films = view.films.filter((film) => film !== id);
  return films.length ? { ...view, films, week: null } : NEW;
};
export const judge = (view: View, id: string): View => {
  const films = [...view.films], place = films.indexOf(id);
  [films[0], films[place]] = [id, films[0]];
  return { ...view, films };
};
