// The one picker: a search that finds a film in either script and, before a word is typed, the films worth offering.
// It stands in the page while no film is chosen, and in a dialog to add one.
import { count } from "../../lib/fmt.ts";
import { esc } from "../../lib/markup.ts";
import { fold } from "../../lib/search.ts";
import { rowAt, showing, type Bench, type Run } from "./run.ts";
import { amount, country, lang, name, plus, poster, say } from "./words.ts";

const SHOWN = 30;
const byTotal = (a: Run, b: Run) => b.last.cum_revenue.value - a.last.cum_revenue.value;
/** A run's size is its first full week, or the nearest thing to one it has. */
const size = (run: Run) => (rowAt(run, 2) ?? rowAt(run, 1) ?? run.rows[0]).week_revenue.value;
export const similar = (runs: Run[], judged: Run) =>
  runs.filter((run) => run !== judged).sort((a, b) => Math.abs(Math.log(size(a) / size(judged))) - Math.abs(Math.log(size(b) / size(judged))));

export function picker(root: HTMLElement, bench: Bench, pick: (id: string) => void) {
  const search = root.querySelector("input")!, found = root.querySelector<HTMLElement>("[data-found]")!, status = root.querySelector<HTMLElement>("[role=status]")!;
  const all = [...bench.runs.values()].map((run) => ({ run, key: fold(`${run.en ?? ""} ${run.ar ?? ""}`) }));
  const latest = all.map(({ run }) => run).filter((run) => showing(bench, run)).sort((a, b) => a.last.rank - b.last.rank);
  let chosen: Run[] = [];

  const list = (runs: Run[]) => `<ul>${runs.map((run) => `<li><button type="button" value="${esc(run.id)}"${chosen.includes(run) ? " disabled" : ""}>${poster(run)}<span>${name(run)}<small>${
    run.country ? `${country(run.country)} · ` : ""}${run.rows[0].end.slice(0, 4)} · ${amount(run.last.cum_revenue, "cum_revenue")}${showing(bench, run) ? "" : plus}</small></span></button></li>`).join("")}</ul>`;
  function draw() {
    const words = fold(search.value), free = (runs: Run[]) => runs.filter((run) => !chosen.includes(run));
    if (!words) {
      status.textContent = "";
      found.innerHTML = (chosen.length ? `<h2>${say("Similar size", "حجم مشابه")}</h2>${list(free(similar([...bench.runs.values()], chosen[0])).slice(0, 6))}` : "")
        + `<h2>${say("Latest top 10", "أعلى 10 الأخيرة")}</h2>${list(free(latest))}`;
      return;
    }
    const runs = all.filter(({ key }) => key.includes(words)).map(({ run }) => run).sort(byTotal);
    status.textContent = runs.length ? count(runs.length, "film", lang) : say("No film matches.", "لا يوجد فيلم مطابق.");
    found.innerHTML = list(runs.slice(0, SHOWN));
  }
  search.addEventListener("input", draw);
  search.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !fold(search.value)) return;
    event.preventDefault(); // or the same press works the button that takes the focus
    found.querySelector<HTMLButtonElement>("button:enabled")?.click();
  });
  found.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("button");
    if (button) pick(button.value);
  });
  return {
    /** Starts again beside the films already chosen, the judged one first. */
    open(films: Run[]) {
      chosen = films;
      search.value = "";
      draw();
    },
  };
}
