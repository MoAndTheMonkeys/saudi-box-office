// The two pieces of markup a page and a browser module both write: a mark and a change, each with its reason in a box
// the browser opens itself (popover). Pure text, so Compare draws the same mark as every other page.
import { CHANGE_WORD, pct, type Change, type Lang } from "./fmt.ts";
import { changeWhy, type Mark } from "./why.ts";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

const box = (id: string, tone: string, head: string, lines: string[]) =>
  `<span class="why ${tone}" id="${id}" popover><b>${esc(head)}</b>${lines.map((line) => `<span>${esc(line)}</span>`).join("")}</span>`;

/** `id` is the box's own on its page. */
export const markHtml = (m: Mark, id: string) =>
  `<button type="button" class="mark ${m.tone}" data-path="${esc(m.path)}" popovertarget="${id}" aria-label="${esc(m.head)}"></button>${box(id, m.tone, m.head, m.lines)}`;

const ARROW = '<svg class="tri" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 1 9.5 9h-9z"/></svg>';
/** An arrow for a screen to show and its word for a screen reader. */
export const arrow = (word: string) => `${ARROW}<span class="vh">${esc(word)} </span>`;

const MOVED = { up: ["up", "ارتفاع"], down: ["down", "انخفاض"] }, STANDS = { up: ["higher", "أعلى"], down: ["lower", "أقل"] };
/** A change as an arrow and a percentage. One that shows no percentage, or no direction, says so in a word and opens why.
 *  `between` two films it is higher or lower, not up or down. */
export function deltaHtml(c: Change, lang: Lang, id: string, label = "", between = false) {
  const side = lang === "ar" ? 1 : 0, words = label && ` <small>${esc(label)}</small>`, moved = c.kind === "up" || c.kind === "down" ? (between ? STANDS : MOVED)[c.kind][side] : "", why = changeWhy(c, lang);
  const head = why && between && moved ? why.head.replace(CHANGE_WORD[c.kind][side], moved[0].toUpperCase() + moved.slice(1)) : why?.head ?? "";
  if (!why) return `<span class="dlt ${c.kind}">${arrow(CHANGE_WORD[c.kind][side])}${pct(c.pct!, lang)}${words}</span>`;
  return `<button type="button" class="dlt ${c.kind}" popovertarget="${id}" aria-label="${esc(`${head} ${label}`.trim())}"><i>${moved ? `${ARROW} ${moved}` : "≈"}</i>${words}</button>${box(id, "grey", head, [why.text])}`;
}
