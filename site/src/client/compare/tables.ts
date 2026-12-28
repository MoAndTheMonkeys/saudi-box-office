// The figures under the race: the key numbers, and every week as the reports printed it.
import { compare, rank, REPORT, settled, SHAPE, SO_FAR } from "./keys.ts";
import { rowAt, span, type Bench, type Figure, type Run } from "./run.ts";
import { amount, dates, delta, lang, marks, name, placed, plus, say } from "./words.ts";

const head = (runs: Run[]) => `<thead><tr><td></td>${runs.map((run, i) => `<th scope="col" class="c${i}">${name(run)}</th>`).join("")}</tr></thead>`;
const none = "<td>–</td>";

/** The report: a small bar chart for each number that tells the runs apart, its films in the order and colours of the race. */
export function report(bench: Bench, runs: Run[]): string {
  return REPORT.map(({ key, unit, text }) => {
    const cells = compare(key, runs, bench), top = Math.max(...cells.map((cell) => cell?.reading.value ?? 0)), leaders = runs.flatMap((_, i) => (cells[i]?.leads ? [i] : []));
    const about = [key.of !== "share" && key.about && say(...key.about), say(...unit)].filter(Boolean).join(say(", ", "، "));
    const lead = runs.length < 2 ? "" : leaders.length > 1 ? say("Level at the top", "تعادل في الصدارة") : leaders.length ? `${say("Highest:", "الأعلى:")} <b class="c${leaders[0]}">${name(runs[leaders[0]])}</b>`
      : cells.filter(Boolean).length > 1 ? say("Not all runs have ended", "لم ينتهِ عرض كل الأفلام") : say("Nothing to compare", "لا رقم للمقارنة");
    return `<div class="kpi"><h2>${say(...key.name)}${about ? ` <small>${about}</small>` : ""}</h2>${lead && `<p>${lead}</p>`}<ul>${cells.map((cell, i) => `<li class="c${i}"><span class="vh">${name(runs[i])}: </span>${
      cell ? `<i style="--v:${(cell.reading.value / top).toFixed(3)}"></i><b>${text(cell.reading, lang)}${cell.reading.floor ? plus : ""}</b>${marks(cell.reading.from)}` : "<b>–</b>"}</li>`).join("")}</ul></div>`;
  }).join("");
}

export function keyNumbers(bench: Bench, runs: Run[]): string {
  const groups = [
    { label: say("How the run went", "كيف سار العرض"), keys: SHAPE },
    { label: settled(bench, runs) ? say("Reported so far", "المنشور حتى الآن") : say("Reported so far: a film still showing, so no leader yet", "المنشور حتى الآن: فيلم ما زال يُعرض، فلا متصدّر بعد"), keys: SO_FAR },
  ];
  return `<table>${head(runs)}${groups.map((group) => `<tbody><tr class="group"><th colspan="${runs.length + 1}" scope="rowgroup">${group.label}</th></tr>${group.keys.map((key) => {
    const cells = compare(key, runs, bench), joint = cells.filter((cell) => cell?.leads).length > 1;
    return `<tr><th scope="row">${say(...key.name)}${key.about ? `<small>${say(...key.about)}</small>` : ""}</th>${cells.map((cell) => {
      if (!cell) return none;
      const { reading, leads, change } = cell, through = key.dates === "through" ? `${say("through", "حتى")} ` : "";
      return `<td><span class="value">${key.text(reading, lang)}${reading.floor ? plus : ""}${marks(reading.from)}${leads ? `<i>◆</i><span class="vh"> ${joint ? say("Joint highest", "تعادل في الصدارة") : say("Highest reported", "الأعلى حسب التقارير")}</span>` : ""}</span>${
        change ? `<span class="change${key.plain ? " plain" : ""}">${delta(change)}</span>` : ""}<small>${through}${dates(reading.from.map(([{ end }]) => end), key.dates === "span")}</small></td>`;
    }).join("")}</tr>`;
  }).join("")}</tbody>`).join("")}</table>`;
}

export function everyWeek(runs: Run[], week: number, of: Figure): string {
  const [own, total] = of.endsWith("revenue") ? (["week_revenue", "cum_revenue"] as const) : (["week_tickets", "cum_tickets"] as const);
  return `<table>${head(runs)}<tbody>${Array.from({ length: span(runs) }, (_, i) => i + 1).map((n) => `<tr${n === week ? ' aria-current="true"' : ""}><th scope="row">${say("Week", "الأسبوع")} ${n}</th>${runs.map((run) => {
    const row = rowAt(run, n);
    return row ? `<td><span class="value">${amount(row[own], own)}${placed(row, own)}</span><small>${amount(row[total], total)}${placed(row, total)} ${say("so far", "حتى الآن")} · ${rank(row.rank, lang)} · ${dates([row.end])}</small></td>` : none;
  }).join("")}</tr>`).join("")}</tbody></table>`;
}
