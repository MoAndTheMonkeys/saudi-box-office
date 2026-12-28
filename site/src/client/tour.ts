// The guided tour (Tour.astro) over the real pages. Its step is kept for this tab, so it goes on after a page change. It
// starts by itself on a first visit to the week page, and from the FAQ. A reader who walks off to another page has left it.
import { act } from "./act";

const KEY = "sbo-tour-step";
const tour = document.querySelector<HTMLElement>("#tour")!, card = tour.querySelector<HTMLElement>(".card")!, spot = tour.querySelector<HTMLElement>(".spot")!;
const steps = [...tour.querySelectorAll("section")], progress = tour.querySelector("progress")!, at = tour.querySelector("[data-at]")!;
const back = tour.querySelector<HTMLButtonElement>("[data-back]")!, next = tour.querySelector<HTMLButtonElement>("[data-next]")!;
const [, root, here] = /^(\/\w+\/)(.*)$/.exec(location.pathname) ?? ["", "/", "?"];
const picks = steps.findIndex((step) => step.dataset.page === "films/"); // the first of the three steps on Films
const still = matchMedia("(prefers-reduced-motion: reduce)");
let step = -1, target: HTMLElement | null = null, waiting = 0;

const kept = () => { try { return Number(sessionStorage.getItem(KEY) ?? -1); } catch { return -1; } };
const keep = (n: number) => { try { if (n < 0) sessionStorage.removeItem(KEY); else sessionStorage.setItem(KEY, String(n)); } catch { /* storage is off: the tour ends with the page */ } };
const visible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.getClientRects().length) ?? null;

/** The step this page is at. The page says more than the step kept, which Safari can lose when pages change fast: Films is at
 *  its ticks, Compare with films at its answer. Elsewhere it is the step kept or, after the browser's own Back, the nearest before it. */
function whereIs(n: number) {
  if (here === "films/") return picks + Math.min(2, document.querySelectorAll(".pick :checked").length);
  if (here === "compare/" && new URLSearchParams(location.search).has("vs")) return Math.max(n, picks + 3);
  while (n >= 0 && steps[n].dataset.page !== here) n--;
  return n;
}

/** Puts the light on the target and the card near it: under it, over it, or in the corner it leaves free. */
function place() {
  if (step < 0) return;
  const box = target?.getBoundingClientRect(), { offsetWidth: w, offsetHeight: h } = card, gap = 14, rtl = document.dir === "rtl";
  spot.hidden = !box;
  let x = (innerWidth - w) / 2, y = innerHeight - h - 12;
  if (box) {
    Object.assign(spot.style, { left: `${box.left - 5}px`, top: `${box.top - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px` });
    x = rtl ? box.right - w : box.left;
    if (box.bottom + gap + h < innerHeight) y = box.bottom + gap;
    else if (box.top - gap - h > 0) y = box.top - gap - h;
    else y = box.top > innerHeight / 2 ? 12 : y;
    // a box to tick is one of a column, any of which the reader may choose: the card stands beside it, or at a phone's foot
    if (target!.closest(".pick")) {
      const side = rtl ? box.left - gap - w : box.right + gap, foot = (visible(".tray")?.getBoundingClientRect().top ?? innerHeight) - h - 12;
      if (side > 12 && side + w < innerWidth - 12) [x, y] = [side, Math.min(box.top, innerHeight - h - 12)];
      else if (foot > box.bottom + gap) y = foot;
    }
  }
  card.style.left = `${Math.max(12, Math.min(x, innerWidth - w - 12))}px`;
  card.style.top = `${y}px`;
}

function show(n: number) {
  clearTimeout(waiting);
  step = n;
  keep(n);
  const own = steps[n], press = own.dataset.press !== undefined;
  steps.forEach((one, i) => { one.hidden = i !== n; });
  progress.value = n + 1;
  at.textContent = String(n + 1);
  back.hidden = !n;
  [...next.children].forEach((word, i) => { (word as HTMLElement).hidden = (n === steps.length - 1) !== !!i; });
  spot.className = `${spot.className.replace(/ ?press(ed)?/g, "")}${press ? " press" : ""}`;
  if (!tour.matches(":popover-open")) tour.showPopover();
  const seek = (tries: number) => { // Compare draws its answer after its data has come
    target = visible(own.dataset.target!);
    if (!target && tries) waiting = window.setTimeout(seek, 100, tries - 1);
    if (target) {
      const { top, bottom } = target.getBoundingClientRect();
      if (top < 0 || bottom > innerHeight) target.scrollIntoView({ block: "center" });
    }
    place();
  };
  seek(80);
  next.focus({ preventScroll: true });
}
function end() {
  const last = step;
  step = -1;
  clearTimeout(waiting);
  keep(-1);
  if (tour.matches(":popover-open")) tour.hidePopover();
  act("tour", last === steps.length - 1 ? "finished" : `left at step ${last + 1}`);
}
function resume() {
  const was = kept();
  if (was < 0) return;
  const now = whereIs(was);
  if (now < 0) { step = was; end(); } else show(now);
}

next.addEventListener("click", () => {
  if (step === steps.length - 1) return end();
  if (steps[step].dataset.press === undefined) return show(step + 1);
  if (!target) return here === "films/" ? go("films/") : undefined; // a search left no film to tick: the list opens again, whole
  const control = target;
  spot.classList.add("pressed"); // the press is seen before it acts
  next.disabled = true;
  setTimeout(() => { next.disabled = false; control.click(); }, still.matches ? 0 : 450);
});
back.addEventListener("click", () => {
  if (step > picks && here === "films/") return document.querySelector<HTMLElement>(".tray li:last-child button")!.click(); // the last tick comes off
  const to = step - 1, { page } = steps[to].dataset;
  if (page === here) return show(to);
  keep(to);
  go(page!);
});
/** Opens a page of the tour. On Films the films stay ticked. */
function go(page: string) {
  const ours = new URLSearchParams(location.search), films = new URLSearchParams();
  for (const name of ["f", "vs"]) if (page === "films/" && ours.has(name)) films.set(name, ours.get(name)!);
  location.href = `${root}${page}${films.size ? `?${films}` : ""}`;
}
tour.querySelector("[data-skip]")!.addEventListener("click", end);
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && step >= 0) end(); });

// The reader presses the real control: a link opens the next step's page, a tick or a film taken off moves the tour where it stands.
document.addEventListener("click", () => setTimeout(follow));
document.addEventListener("change", () => setTimeout(follow));
function follow() {
  if (step < 0 || here !== "films/") return;
  const now = whereIs(step);
  if (now !== step) show(now); else { target = visible(steps[step].dataset.target!); place(); }
}
addEventListener("scroll", place, { passive: true });
addEventListener("resize", place);
new ResizeObserver(place).observe(document.body);
addEventListener("pageshow", ({ persisted }) => { if (persisted) resume(); });

const replay = document.querySelector<HTMLElement>("[data-replay]");
if (replay) {
  replay.onclick = () => { keep(0); location.href = root; };
  try { sessionStorage.getItem(KEY); } catch { replay.hidden = true; } // no step can be kept from page to page
}

document.addEventListener("DOMContentLoaded", () => { // every other script of the page has run
  // Where a visit cannot be remembered no tour opens by itself, or every visit would open one.
  try {
    if (!here && kept() < 0 && !localStorage.getItem("sbo-tour")) { localStorage.setItem("sbo-tour", "seen"); keep(0); }
  } catch { /* storage is off */ }
  resume();
});
