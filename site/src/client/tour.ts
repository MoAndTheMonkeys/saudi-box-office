// The tour (Tour.astro): it opens on a first visit and from the FAQ's button. Scripts off, it stays closed.
import { act } from "./act";

const tour = document.querySelector<HTMLDialogElement>("#tour")!;
const steps = [...tour.querySelectorAll("section")], progress = tour.querySelector("progress")!;
const back = tour.querySelector<HTMLElement>("[data-back]")!, next = tour.querySelector<HTMLElement>("[data-next]")!;

function show(step: number) {
  steps.forEach((section, i) => { section.hidden = i !== step; });
  progress.value = step + 1;
  back.hidden = !step;
  [...next.children].forEach((word, i) => { (word as HTMLElement).hidden = (step === steps.length - 1) !== !!i; });
  back.onclick = () => { show(step - 1); if (step === 1) next.focus(); };
  next.onclick = () => (step === steps.length - 1 ? tour.close() : show(step + 1));
}
tour.addEventListener("close", () => act("tour", progress.value === steps.length ? "finished" : `left at step ${progress.value}`));
function start() { show(0); tour.showModal(); }

const replay = document.querySelector<HTMLElement>("[data-replay]");
if (replay) { replay.hidden = false; replay.onclick = start; }

// Where a visit cannot be remembered no tour opens by itself, or every page would open one.
try {
  if (!localStorage.getItem("sbo-tour")) {
    localStorage.setItem("sbo-tour", "seen");
    start();
  }
} catch { /* storage is off */ }
