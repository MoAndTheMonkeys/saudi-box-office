// The race: which film is ahead at one week of run, in a sentence and as a bar a film.
import { change } from "../../lib/fmt.ts";
import { esc } from "../../lib/markup.ts";
import { absence, left, rowAt, showing, verdict, type Bench, type Figure, type Gap, type Run } from "./run.ts";
import { amount, dates, delta, lang, marks, name, placed, plus, poster, say, title } from "./words.ts";

/** A gap in the unit where its rounding is a whole step, so it never shows a digit the reports did not print:
 *  300,000 known to the nearest 100,000 is "0.3M", not "300.0K". */
export function gapText({ value, precision }: Gap, of: Figure): string {
  const unit = precision >= 1e4 ? 1e6 : precision >= 100 ? 1e3 : 1;
  if (value >= unit) return amount({ value, precision }, of);
  return amount({ value: unit, precision }, of).replace(/[\d.]+/, (value / unit).toFixed(Math.log10(unit / precision)));
}

export function sentence(runs: Run[], week: number, of: Figure): string {
  const v = verdict(runs, week, of), a = `<b>${name(runs[0])}</b>`;
  if (v.is === "absent") return say(`${a} has no figure in week ${week}.`, `لا رقم لـ${a} في الأسبوع ${week}.`);
  const when = of.startsWith("cum") ? say(`through week ${week}`, `حتى الأسبوع ${week}`) : say(`in week ${week}`, `في الأسبوع ${week}`);
  const unit = (figure: string) => `<b class="sum">${figure}${of.endsWith("tickets") ? say(" tickets", " تذكرة") : ""}</b>`;
  if (v.is === "alone") return `${a}: ${unit(amount(v.row[of], of))} ${when}`;
  const b = `<b>${name(v.rival.run)}</b>`, why = marks([v.row, v.rival.row].map((row) => [row, [of, "weeks_in_release"]]));
  if (!("gap" in v)) {
    const even = v.is === "level" ? say(`${a} and ${b} are level`, `${a} و${b} متعادلان`) : say(`${a} and ${b} are too close to call`, `${a} و${b} متقاربان، والتقريب لا يحسم أيّهما أعلى`);
    return `${even} ${when}${why}`;
  }
  const by = unit(gapText(v.gap, of)), order = v.is === "leads" ? say(`${a} leads ${b}`, `${a} يتقدّم على ${b}`) : say(`${a} trails ${b}`, `${a} يتأخر عن ${b}`);
  return `${order} ${v.gap.under ? say(`by less than ${by}`, `بفارق أقل من ${by}`) : say(`by about ${by}`, `بفارق نحو ${by}`)} ${when}${why}`;
}

/** What the week read does not show: where the run went after it, or why it has no figure there. */
function after(bench: Bench, run: Run, week: number, of: Figure): string {
  const { last } = run, row = rowAt(run, week);
  if (!row) {
    const { why, week: n } = absence(bench, run, week);
    return {
      late: say(`first reported in week ${n}`, `أول ظهور في الأسبوع ${n}`), left: say(`left the top 10 after week ${n}`, `خرج من أعلى 10 بعد الأسبوع ${n}`),
      unreported: say(`last reported in week ${n}; the weeks after have no report`, `آخر ظهور في الأسبوع ${n}، ولا تقارير للأسابيع التالية`),
      ahead: say("not this far yet", "لم يبلغ هذا الأسبوع بعد"), outside: say("outside the top 10 that week", "خارج أعلى 10 ذلك الأسبوع"), gap: say("no report that week", "لا تقرير ذلك الأسبوع"),
    }[why];
  }
  const total = of.endsWith("revenue") ? "cum_revenue" : "cum_tickets", ended = !showing(bench, run);
  if (last.week > week) {
    const figure = amount(last[total], total) + (ended ? plus : "") + marks([[last, [total]]]);
    return `${say(`went on to ${figure} by week ${last.week}`, `وصل إلى ${figure} حتى الأسبوع ${last.week}`)} · ${dates([last.end])}`;
  }
  const state = !ended ? say("its latest week", "آخر أسابيعه") : left(bench, run) ? say("its last week in the top 10", "آخر أسبوع له في أعلى 10") : say("its last reported week", "آخر أسبوع منشور له");
  return `${state} · ${dates([row.end])}`;
}

/** A bar's length grows from the one it had, so a move of the week is seen as a move (compare.css, --from). */
const lengths = new Map<string, number>();
export function rows(bench: Bench, runs: Run[], week: number, of: Figure): string {
  const at = runs.map((run) => rowAt(run, week)), top = Math.max(...at.map((row) => row?.[of].value ?? 0)), judged = at[0];
  return runs.map((run, i) => {
    const row = at[i], length = row ? Math.max(1, (100 * row[of].value) / top) : 0, from = lengths.get(run.id) ?? length;
    lengths.set(run.id, length);
    // beside a total, that week on its own: a lead built early can be shrinking
    const alone = of === "cum_revenue" ? "week_revenue" : of === "cum_tickets" ? "week_tickets" : null;
    const that = row && alone ? `<b>${amount(row[alone], alone)}${marks([[row, [alone]]])} ${say("that week", "ذلك الأسبوع")}</b> · ` : "";
    return `<li class="c${i}" data-film="${esc(run.id)}">${poster(run)}
      <div class="who"><a href="/${lang}/film/${esc(run.film)}/">${name(run)}</a>${i
        ? `<button type="button" data-judge aria-label="${esc(`${say("Make this the main film", "اجعله الفيلم الرئيسي")}: ${title(run)}`)}">${say("Make this the main film", "اجعله الفيلم الرئيسي")}</button>`
        : `<small>${runs.length > 1 ? say("Main film", "الفيلم الرئيسي") : ""}</small>`}</div>
      <div class="bar">${row ? `<i style="--v:${length.toFixed(1)};--from:${from.toFixed(1)}"></i>` : ""}<span class="value">${row ? amount(row[of], of) + placed(row, of) : "–"}</span><span class="change">${
        i && row && judged ? delta(change(row[of], judged[of])) : ""}</span></div>
      <p>${that}${after(bench, run, week, of)}</p>
      <button type="button" class="out" data-remove aria-label="${esc(`${say("Remove", "إزالة")}: ${title(run)}`)}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 2 8 8M10 2l-8 8"/></svg></button></li>`;
  }).join("");
}
