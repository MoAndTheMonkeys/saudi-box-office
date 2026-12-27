// Trends: the years laid over each other, the countries' shares, and every month.
import { addDays, count, countryName, day, fig, month, num, pct, weekRange } from "../src/lib/fmt";
import { read } from "./documents";
import { faultsOf } from "./layout";
import { expect, open, test } from "./reader";
import { byCountry, figure, highest, LANGS, latest, marks, reportOf, reports, silent, total, weeks } from "./truth";

const year = latest.end_date.slice(0, 4);
/** The report weeks of the newest report's year, and the two years before it, each week 364 days before the one it stands under. */
const own = Array.from({ length: 120 }, (_, i) => addDays(latest.end_date, 7 * (i - 60))).filter((end) => end.startsWith(year));
const lines = [0, 1, 2]
  .map((back) => ({ year: String(+year - back), ends: own.map((end) => addDays(end, -364 * back)) }))
  .filter(({ ends }) => ends.some((end) => reportOf.has(end)));
const held = (ends: string[]) => ends.filter((end) => reportOf.has(end));
/** A month's report weeks: those listed under it and, in the newest month, one for each Wednesday to come. */
const slots = (key: string) =>
  weeks.filter((w) => w.month === key).length +
  (key === latest.month ? Array.from({ length: 5 }, (_, i) => addDays(latest.end_date, 4 + 7 * i)).filter((wednesday) => wednesday.startsWith(key)).length : 0);

for (const lang of LANGS)
  test(`Trends adds up the reports by week, country and month, in ${lang}`, async ({ page }) => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      week = (end: string) => `/${lang}/week/${end}/`;
    const country = (code: string) => (code === "XX" ? say("Other", "دول أخرى") : countryName(code, lang)),
      part = (v: number, of: number) => pct(v ? Math.round((100 * v) / of) || "<1" : 0, lang);
    const [got] = await read(page, [`/${lang}/trends/`], (doc, { seen, fig, href, style, each }) => ({
      names: each(doc, ".years", (chart) =>
        each(chart, ".name", (name) => [fig(name.querySelector(".fig")) ?? seen(name), seen(name.querySelector("small")), href(name.querySelector("a"))]),
      ),
      weeks: each(doc, ".market tbody tr", (tr) => [seen(tr.querySelector("th")), ...each(tr, "td", (td) => [fig(td), href(td.querySelector("a"))])]),
      key: each(doc, ".key li", seen),
      bars: each(doc, ".months li:has(.split)", (li) => [
        seen(li.querySelector("a")),
        href(li.querySelector("a")),
        each(li, ".split li", (part) => [seen(part.querySelector("bdi")), +style(part, "--v")!]),
      ]),
      shares: each(doc, ".countries tbody tr", (tr) => each(tr, "th, td", seen)),
      months: each(doc, ".by table", (table) =>
        each(table, "tbody tr", (tr) => [
          seen(tr.querySelector("th")),
          ...each(tr, "td", (td) => [
            fig(td.querySelector(".fig")) ?? (seen(td)?.startsWith("–") ? "–" : ""),
            seen(td.querySelector("small")),
            href(td.querySelector("a")),
            +style(td, "--v")!.replace("%", ""),
          ]),
        ]),
      ),
    }));
    const names = (dates: (end: string) => string) => [
      ...lines
        .toReversed()
        .filter(({ ends }) => held(ends).length > 12)
        .map(({ ends }) => {
          const end = highest(held(ends), (one) => reportOf.get(one)!.revenue.value!);
          return [figure([end, "revenue"], lang), dates(end), week(end)];
        }),
      ...lines.toReversed().map((line) => [line.year, null, null]),
    ];
    const { months, codes, all } = byCountry(latest.end_date),
      everything = total(codes.map(all)),
      named = (key: string) => `${month(+key.slice(5), lang, true)} ${key.slice(0, 4)}`;
    const byMonth = (by: "revenue" | "tickets") => {
      const cells = Array.from({ length: 12 }, (_, i) =>
        lines
          .map((line) => `${line.year}-${String(i + 1).padStart(2, "0")}`)
          .map((key) => {
            const of = reports.filter((r) => r.month === key),
              missing = of.length < slots(key);
            return {
              of,
              all: total(of.map((r) => r[by].value!)),
              some: missing ? say(`${of.length} of ${count(slots(key), "week", lang)}`, `${of.length} من ${count(slots(key), "week", lang)}`) : null,
            };
          }),
      );
      const top = Math.max(...cells.flat().map((cell) => cell.all));
      return cells.map((row, i) => [
        month(i + 1, lang, true),
        ...row.map(({ of, all, some }) => [
          of.length
            ? [num(all, lang, Math.max(...of.map((r) => fig(r[by]).precision))), ...of.flatMap((r) => marks([[r.end_date, by]], lang))].join(" | ")
            : some
              ? "–"
              : "",
          some,
          of.length ? week(of.at(-1)!.end_date) : null,
          expect.closeTo((100 * all) / top, 1),
        ]),
      ]);
    };
    expect(got).toEqual({
      names: [names((end) => day(end, lang)), names((end) => weekRange(end, lang).slice(0, -5))],
      weeks: own.map((end, i) => [
        day(end, lang),
        ...lines.map(({ ends }) => (reportOf.has(ends[i]) ? [figure([ends[i], "revenue"], lang), week(ends[i])] : [silent.includes(ends[i]) ? "–" : "", null])),
      ]),
      key: codes.map((code) => `${country(code)} ${part(all(code), everything)}`),
      bars: months
        .filter((m) => m.held.length)
        .map((m) => {
          const sum = total(codes.map(m.of));
          return [named(m.key), week(m.held.at(-1)!.end_date), codes.filter(m.of).map((code) => [country(code), expect.closeTo((100 * m.of(code)) / sum, 1)])];
        }),
      shares: months.map((m) => [named(m.key), ...codes.map((code) => (m.held.length ? part(m.of(code), total(codes.map(m.of))) : "–"))]),
      months: [byMonth("revenue"), byMonth("tickets")],
    });
  });

test("the months turn from revenue to tickets, and the details open", async ({ page }) => {
  await open(page, "/en/trends/");
  await expect(page.locator(".by table:visible")).toHaveAttribute("data-by", "revenue");
  await page.getByRole("radio", { name: "Tickets" }).check();
  await expect(page.locator(".by table:visible")).toHaveAttribute("data-by", "tickets");
  for (const [name, rows] of [
    ["Every week", own.length],
    ["Every share", 12],
  ] as const) {
    await page.locator("summary", { hasText: name }).click();
    await expect(page.locator("details", { hasText: name }).locator("tbody tr:visible")).toHaveCount(rows);
  }
  await expect(page.getByRole("region", { name: "Every share" })).toHaveAttribute("tabindex", "0"); // the keyboard can push it sideways
});

test("the months fit the narrowest phones with a mark beside every figure", async ({ page }) => {
  for (const lang of LANGS) {
    await open(page, `/${lang}/trends/`);
    await page.evaluate(() => {
      for (const figure of document.querySelectorAll(".by td .fig:not(:has(.mark))")) figure.insertAdjacentHTML("beforeend", '<button class="mark red"></button>');
    });
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await faultsOf(page), `${lang} at ${width}`).toEqual([]);
    }
  }
});
