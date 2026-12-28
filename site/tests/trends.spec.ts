// Trends: whether the market grows, which months are busiest and whose films earn the money, each added up here again.
import { addDays, change, CHANGE_WORD, count, countryName, fig, month, num, over, pct, sar, sum, type Bounds, type Fig } from "../src/lib/fmt";
import { read } from "./documents";
import { faultsOf } from "./layout";
import { expect, open, test } from "./reader";
import { byCountry, LANGS, latest, marks, reportOf, reports, slots, total, yearBefore } from "./truth";

const labelled = [...new Set(reports.map((r) => r.month.slice(0, 4)))].reverse(), // a week belongs to the year of its label
  years = labelled.slice(0, 3),
  end = latest.end_date;
/** The last 52 weeks, each with the week 364 days before it, where both have a report. */
const pairs = Array.from({ length: 52 }, (_, i) => addDays(end, -7 * i))
  .map((week) => [reportOf.get(week), reportOf.get(addDays(week, -364))] as const)
  .flatMap(([now, before]) => (now && before ? [[now, before] as const] : []));

for (const lang of LANGS)
  test(`Trends adds up the reports by year, month and country, in ${lang}`, async ({ page }) => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      side = lang === "ar" ? 1 : 0,
      short = (v: number) => num(v, lang, 1e5),
      whole = (v: number) => pct(v > 0 && v < 0.5 ? "<1" : Math.round(v), lang);
    const [got] = await read(page, [`/${lang}/trends/`], (doc, { seen, fig, href, style, each }) => ({
      says: seen(doc.querySelector("h1")),
      basis: seen(doc.querySelector(".basis")),
      facts: each(doc, ".facts dd", (dd) => [seen(dd.querySelector("b")), seen(dd.querySelector("span"))]),
      busy: seen(doc.querySelector("#when")),
      bars: each(doc, ".chart li", (li) => each(li, "i", (i) => [i.getAttribute("title"), +style(i, "--v")!, i.classList.contains("thin")])),
      whose: seen(doc.querySelector("#whose")),
      lands: each(doc, ".lands > li:not(.axis)", (li) => ({
        name: [...li.querySelector(".land")!.childNodes].filter((node) => !/^(B|SMALL)$/.test(node.nodeName)).map((node) => node.textContent).join("").trim(),
        now: seen(li.querySelector(".land b")),
        before: seen(li.querySelector(".land small")),
        months: each(li, "ol li", (one) => one.getAttribute("title")),
        peak: each(li, "ol small", seen),
        thin: each(li, "ol i", (i) => i.classList.contains("thin")),
      })),
      table: each(doc, "details tbody tr", (tr) => [
        seen(tr.querySelector("th")),
        ...each(tr, "td", (td) => (td.querySelector(".fig") ? [fig(td.querySelector(".fig")), seen(td.querySelector("small")), href(td.querySelector("a"))] : seen(td))),
      ]),
    }));

    const all = (at: 0 | 1, by: "revenue" | "tickets") => sum(pairs.map((pair) => fig(pair[at][by])));
    const [money, before, people, were] = [all(0, "revenue"), all(1, "revenue"), all(0, "tickets"), all(1, "tickets")],
      price = over(money, people),
      was = over(before, were);
    const moved = (a: Fig | Bounds, b: Fig | Bounds) => {
      const { kind, pct: by } = change(a, b);
      return by === null || kind === "flat" ? CHANGE_WORD[kind][side] : `${kind === "up" ? "▲" : "▼"} ${pct(by, lang)}`;
    };
    const against = (a: string, b: string) => say(`${a}, against ${b}`, `${a} مقابل ${b}`),
      riyals = (f: Fig) => sar(f.value, lang, 1e5);
    expect(got.facts).toEqual([
      [moved(money, before), against(riyals(money), riyals(before))],
      [moved(people, were), against(short(people.value), short(were.value))],
      [moved(price, was), against(say(`SAR ${price.value.toFixed(1)}`, `${price.value.toFixed(1)} ريال`), was.value.toFixed(1))],
    ]);
    const grown = change(money, before);
    if (grown.pct) expect(got.says).toContain(pct(grown.pct, lang));
    expect(got.basis).toContain(count(pairs.length, "week", lang));

    // a month is read by its average week, and one with under half of its weeks reported is drawn as a dashed outline
    const every = Array.from({ length: 12 }, (_, i) =>
      labelled.map((y) => {
        const key = `${y}-${String(i + 1).padStart(2, "0")}`,
          held = reports.filter((r) => r.month === key),
          made = total(held.map((r) => r.revenue.value!));
        return { y, held, slots: slots(key), made, mean: made / held.length, thin: held.length * 2 < slots(key) };
      }),
    );
    const months = every.map((cells) => cells.slice(0, years.length));
    const roof = 1e7 * Math.ceil(Math.max(...months.flat().map((cell) => cell.mean || 0)) / 1e7),
      weeksOf = (cell: (typeof months)[number][number]) =>
        say(`${cell.held.length} of ${count(cell.slots, "week", lang)}`, `${cell.held.length} من ${count(cell.slots, "week", lang)}`);
    expect(got.bars).toEqual(
      months.map((cells, i) =>
        cells
          .filter((cell) => cell.held.length)
          .toReversed()
          .map((cell) => [`${month(i + 1, lang, true)} ${cell.y}: ${short(cell.mean)} · ${weeksOf(cell)}`, expect.closeTo(cell.mean / roof, 3), cell.thin]),
      ),
    );
    const typical = every // a year too old to draw still counts
      .map((cells, i) => ({ name: month(i + 1, lang), sure: cells.filter((cell) => cell.held.length && !cell.thin) }))
      .filter(({ sure }) => sure.length)
      .map(({ name, sure }) => ({ name, mean: total(sure.map((cell) => cell.mean)) / sure.length }))
      .sort((a, b) => b.mean - a.mean);
    expect(got.busy).toBe(
      say(
        `${typical[0].name} and ${typical[1].name} earn the most a week, ${typical.at(-1)!.name} the least`,
        `${typical[0].name} و${typical[1].name} الأعلى إيرادًا في الأسبوع، و${typical.at(-1)!.name} الأقل`,
      ),
    );
    expect(got.table).toEqual(
      every.map((cells, i) => [
        month(i + 1, lang),
        ...cells.map((cell) =>
          cell.held.length
            ? [
                [short(cell.made), ...cell.held.flatMap((r) => marks([[r.end_date, "revenue"]], lang))].join(" | "),
                say(`${short(cell.mean)} a week`, `${short(cell.mean)} في الأسبوع`) + (cell.held.length < cell.slots ? ` · ${weeksOf(cell)}` : ""),
                `/${lang}/week/${cell.held.at(-1)!.end_date}/`,
              ]
            : cell.slots
              ? "–"
              : "",
        ),
      ]),
    );

    // each country's part of all cinema revenue, against the twelve months before
    const now = byCountry(end),
      then = byCountry(...yearBefore());
    const part = ({ all, everything }: typeof now, codes: string[]) => (100 * total(codes.map(all))) / everything,
      main = now.codes.filter((code) => !/XX|NA/.test(code) && part(now, [code]) >= 1).sort((a, b) => now.all(b) - now.all(a)),
      rest = (of: typeof now) => of.codes.filter((code) => code !== "NA" && !main.includes(code));
    const lands = [
      ...main.map((code) => ({ name: countryName(code, lang), codes: [code], before: [code] })),
      { name: say("Other countries", "دول أخرى"), codes: rest(now), before: rest(then) },
      { name: say("Outside top 10", "خارج أعلى 10"), codes: ["NA"], before: ["NA"] },
    ];
    const thin = now.months.map(({ key, held }) => held.length * 2 < slots(key));
    expect(got.lands).toEqual(
      lands.map(({ name, codes, before }) => {
        const by = now.months.map((m) => (m.held.length ? (100 * total(codes.map(m.of))) / m.whole : null)),
          was = whole(part(then, before));
        return {
          name,
          now: whole(part(now, codes)),
          before: say(`${was} a year before`, `${was} قبل عام`),
          months: now.months.map(({ key }, i) => `${month(+key.slice(5), lang, true)} ${key.slice(0, 4)}: ${by[i] === null ? "–" : whole(by[i])}`),
          peak: [Math.max(...by.map((v, i) => (thin[i] ? 0 : (v ?? 0))))].filter(Boolean).map(whole),
          thin,
        };
      }),
    );
    expect(got.whose).toContain(whole(part(now, ["SA"])));
    expect(got.whose).toContain(whole(part(then, ["SA"])));
  });

test("the monthly figures open in a table the keyboard can push sideways", async ({ page }) => {
  await open(page, "/en/trends/");
  await expect(page.locator("details tbody tr:visible")).toHaveCount(0);
  await page.locator("summary", { hasText: "All monthly figures" }).click();
  await expect(page.locator("details tbody tr:visible")).toHaveCount(12);
  await expect(page.getByRole("region", { name: "All monthly figures" })).toHaveAttribute("tabindex", "0");
});

test("the page fits the narrowest phones with a mark beside every monthly figure", async ({ page }) => {
  for (const lang of LANGS) {
    await open(page, `/${lang}/trends/`);
    await page.evaluate(() => {
      document.querySelector("details")!.open = true;
      for (const figure of document.querySelectorAll("td .fig:not(:has(.mark))")) figure.insertAdjacentHTML("beforeend", '<button class="mark red"></button>');
    });
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await faultsOf(page), `${lang} at ${width}`).toEqual([]);
    }
  }
});
