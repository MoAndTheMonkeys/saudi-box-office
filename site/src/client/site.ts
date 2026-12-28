// What every page's script does.
import { act } from "./act";
import "./tour";

// A mark's reason opens on a tap, Enter and Escape by itself (popover). A mouse also opens it by resting on the mark:
// through the button's own click, because only that gives the box its place in Firefox.
const HOVER = "[popovertarget]:is(.mark, .dlt)";
let hovered: HTMLElement | null = null;
const boxOf = (button: HTMLElement) => document.getElementById(button.getAttribute("popovertarget")!)!;
document.addEventListener("pointerover", (event) => {
  const button = (event.target as Element).closest<HTMLElement>(HOVER);
  if (event.pointerType !== "mouse" || button === hovered) return;
  if (hovered) boxOf(hovered).hidePopover();
  hovered = null;
  if (!button || boxOf(button).matches(":popover-open")) return;
  button.click();
  hovered = button;
});
document.addEventListener("click", (event) => {
  if (!hovered || !event.isTrusted || !hovered.contains(event.target as Node)) return;
  event.preventDefault(); // a click on a box the mouse has opened keeps it
  hovered = null;
});

// The bare address takes a reader back to the language they picked.
document.addEventListener("click", (event) => {
  const picked = (event.target as Element).closest<HTMLElement>("[data-lang]")?.dataset.lang;
  try { if (picked) localStorage.setItem("sbo-lang", picked); } catch { /* storage is off: nothing to remember */ }
});

// What a reader takes away, checks at its source or switches, on any page.
document.addEventListener("click", (event) => {
  const link = (event.target as Element).closest("a");
  if (!link) return;
  if (link.hasAttribute("download")) act("download", link.pathname.split("/").at(-1));
  else if (link.dataset.lang) act("language", link.dataset.lang);
  else if (link.dataset.trailer) act("trailer", link.dataset.trailer);
  else if (link.classList.contains("src")) act("source", location.pathname);
});
document.addEventListener("change", ({ target }) => {
  if (target instanceof HTMLInputElement && target.name === "by") act("top10", target.value);
});

// A film that has opened since the page was built is no longer coming. The dates are Riyadh's.
const today = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
for (const film of document.querySelectorAll<HTMLElement>("[data-opens]")) film.hidden = film.dataset.opens! <= today;
for (const week of document.querySelectorAll<HTMLElement>("[data-ends]")) week.hidden = week.dataset.ends! < today;

// A page built weeks ago says that the next report is awaited, by the reader's own clock.
const awaited = document.querySelector<HTMLElement>("[data-awaited]");
if (awaited && Date.now() > Date.parse(awaited.dataset.awaited!)) awaited.hidden = false;
