// The two lists of films: every film's measures, what the Saudi list opens on, then what a reader does with them: search, choose, sort, tick, compare.
import { addDays, count, countryName, day, month, num, pct, rough } from "../src/lib/fmt";
import { read } from "./documents";
import { DESKTOP, expect, FIREFOX, open, PHONE, SAFARI, test, type Page } from "./reader";
import { at, byCountry, countryOf, isFloor, LANGS, latest, marked, marks, newest, reports, runs, shape, slots, title, total, weeks, yearBefore, type Row, type Run } from "./truth";

const shapes = new Map(runs.map((run) => [run, shape(run)]));
const ranked = newest.toSorted((a, b) => shapes.get(b)!.total - shapes.get(a)!.total);
const saudis = ranked.filter(({ film }) => countryOf(film) === "SA");
const yearOf = (run: Run) => run.rows[0].end.slice(0, 4);
const ratingOf = (run: Run) => run.rows.findLast(({ entry }) => entry.rating.value)?.entry.rating.value;
const ids = (list: Run[]) => list.map((run) => run.film.id);
/** The films on the screen, in order. */
const shown = (page: Page) => page.locator("tbody tr:visible .open").evaluateAll((all) => all.map((a) => a.getAttribute("href")!.split("/").at(-2)!));
const cut = (list: Run[]) => ids(list).slice(0, 50);

for (const lang of LANGS)
  test.describe(lang, () => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      films = `/${lang}/films/`;

    test("the lists give every film its measures, highest total first", async ({ page }) => {
      const [all, saudi] = await read(page, [films, `/${lang}/saudi-films/`], (doc, { seen, fig, href, each }) => ({
        said: seen(doc.querySelector("[data-count]")),
        films: each(doc, "tbody tr", (tr) => ({
          name: fig(tr.querySelector(".name")),
          to: href(tr.querySelector(".open")),
          about: fig(tr.querySelector("small")),
          run: tr.querySelector("input")!.value,
          saudi: !!tr.querySelector(".ctry.sa"),
          cells: each(tr, "td.n", fig),
        })),
      }));
      expect(all).toEqual({ said: count(ranked.length, "film", lang), films: ranked.map(row) });
      expect(saudi).toEqual({ said: count(saudis.length, "film", lang), films: saudis.map(row) });
    });
    /** A film as its row prints it: its newest run. */
    function row(run: Run) {
      const { film, last, rows } = run,
        s = shapes.get(run)!,
        code = countryOf(film),
        rated = rows.findLast(({ entry }) => entry.rating.value),
        WEEK = ["week_revenue", "weeks_in_release"] as const;
      const on = (row: Row, names: readonly Parameters<typeof at>[1][]) => names.map((name) => at(row, name)),
        past = last.end < latest.end_date ? "+" : "";
      const value = (row: Row | undefined, names: readonly ("week_revenue" | "cum_revenue" | "cum_tickets" | "weeks_in_release")[], plus = "") => {
        const field = row?.entry[names[0]];
        return field ? marked(num(field.value!, lang, field.precision) + plus, on(row!, names), lang) : "–";
      };
      const unsure = rough(s.peak) ? "≈" : "",
        whole = Math.round(100 * s.peak.value);
      return {
        name: marked(
          title(film, lang),
          rows.flatMap((r) => [[r.end, `entries/${r.entry.rank}`], at(r, "title")]),
          lang,
        ),
        to: `/${lang}/film/${film.id}/`,
        run: run.id,
        saudi: code === "SA",
        about: [
          [code && countryName(code, lang), rated?.entry.rating.value, yearOf(run)].filter(Boolean).join(" · "),
          ...marks([at(last, "country")], lang),
          ...(rated ? marks([at(rated, "rating")], lang) : []),
        ].join(" | "),
        cells: [
          value(last, ["cum_revenue"], past),
          value(last, ["cum_tickets"], past),
          value(s.opened, WEEK),
          value(s.two, WEEK),
          s.hold === undefined
            ? "–"
            : marked(
                pct(Math.round(100 * s.hold), lang),
                [s.two!, s.three!].flatMap((row) => on(row, WEEK)),
                lang,
              ),
          value(s.best, ["week_revenue"]),
          `${s.weeks}${isFloor(run) ? "+" : ""}`,
          String(s.rank),
          marked(unsure + (whole ? pct(whole, lang) : `<${pct(1, lang)}`), [at(s.peak.row, "week_revenue"), [s.peak.row.end, "revenue"]], lang),
          marked(
            String(Math.round(s.price)),
            rows.flatMap((row) => on(row, ["week_revenue", "week_tickets"])),
            lang,
          ),
          day(rows[0].end, lang, true),
          day(last.end, lang, true),
          s.opened ? marked(day(s.opened.end, lang, true), [at(s.opened, "weeks_in_release")], lang) : "–",
        ],
      };
    }

    test("the list sorts by every measure, both ways, and what is not reported stands last", async ({ page }) => {
      const names = [...new Set(ranked.map(({ film }) => title(film, lang)))].sort(new Intl.Collator(lang, { numeric: true, sensitivity: "base" }).compare);
      const BY: Record<string, (run: Run) => number | undefined> = {
        total: (run) => shapes.get(run)!.total,
        tickets: (run) => shapes.get(run)!.tickets,
        opening: (run) => shapes.get(run)!.opened?.entry.week_revenue.value ?? undefined,
        w2: (run) => shapes.get(run)!.w2,
        hold: (run) => shapes.get(run)!.hold,
        best: (run) => shapes.get(run)!.best.entry.week_revenue.value!,
        weeks: (run) => shapes.get(run)!.weeks,
        rank: (run) => shapes.get(run)!.rank,
        share: (run) => shapes.get(run)!.peak.value,
        atp: (run) => shapes.get(run)!.price,
        first: (run) => Date.parse(run.rows[0].end),
        last: (run) => Date.parse(run.last.end),
        release: (run) => (shapes.get(run)!.opened ? Date.parse(shapes.get(run)!.opened!.end) : undefined),
        title: (run) => names.indexOf(title(run.film, lang)),
      };
      const byId = new Map(ranked.map((run) => [run.film.id, run])),
        wrong: string[] = [];
      await open(page, films);
      const sort = page.getByRole("combobox", { name: say("Sort by", "ترتيب حسب") }),
        turnRound = page.locator("[data-turn]"),
        rises = ["rank", "title"];
      for (const [key, of] of Object.entries(BY)) {
        await sort.selectOption(key);
        for (const turn of [0, 1]) {
          if (turn) await turnRound.click();
          const way = await page.locator(`th:has([data-key=${key}])`).getAttribute("aria-sort"),
            up = way === "ascending";
          if (up !== (rises.includes(key) !== !!turn)) wrong.push(`${key} says ${way} at turn ${turn}`);
          const values = (await page.locator("tbody tr .open").evaluateAll((all) => all.map((a) => a.getAttribute("href")!.split("/").at(-2)!))).map((id) =>
            of(byId.get(id)!),
          );
          values.forEach((v, i) => {
            // to nine digits, as the page keeps them
            const before = values[i - 1];
            if (i && (before === undefined ? v !== undefined : v !== undefined && (up ? before - v : v - before) > 1e-8 * Math.abs(v)))
              wrong.push(`${key}, ${way}: ${before} before ${v}`);
          });
        }
      }
      expect(wrong).toEqual([]);
      await page.locator("[data-key=best]").click(); // a heading does the same
      await expect(sort).toHaveValue("best");
      await expect(page.locator("th:has([data-key=best])")).toHaveAttribute("aria-sort", "descending");
    });

    test("a film is found by either of its names, and the filters add up", SAFARI, async ({ page }) => {
      await open(page, films);
      const field = page.getByRole("searchbox"),
        said = page.locator("[data-count]"),
        clear = page.getByRole("button", { name: say("Clear", "مسح") });
      const twice = ranked.find(({ film }) => film.title_ar && film.title_latin && /[a-z]{4}/i.test(film.title_latin))!;
      for (const name of [twice.film.title_ar!, ` ${twice.film.title_latin!.toUpperCase()}`]) {
        await field.fill(name);
        expect(await shown(page)).toContain(twice.film.id);
      }
      await field.fill("zzzz");
      await expect(page.getByText(say("No film matches.", "لا يوجد فيلم مطابق."))).toBeVisible();
      await clear.click();
      await expect(field).toBeFocused();
      const like = saudis.find((run) => ratingOf(run))!,
        year = yearOf(like),
        rating = ratingOf(like)!;
      let left = ranked;
      await expect(said).toHaveText(count(left.length, "film", lang));
      for (const [label, value, keep] of [
        [say("Year of first report", "سنة أول تقرير"), year, (run: Run) => yearOf(run) === year],
        [say("Country", "الدولة"), "SA", (run: Run) => countryOf(run.film) === "SA"],
        [say("Age rating", "التصنيف العمري"), rating, (run: Run) => ratingOf(run) === rating],
      ] as const) {
        await page.getByRole("combobox", { name: label, exact: true }).selectOption(value);
        left = left.filter(keep);
        await expect(said).toHaveText(count(left.length, "film", lang));
        expect(await shown(page)).toEqual(cut(left));
      }
      await clear.click();
      await page.getByRole("checkbox", { name: say("Latest top 10", "أعلى 10 الأخيرة") }).check();
      expect((await shown(page)).sort()).toEqual(latest.entries.map((e) => e.film_id).sort());
    });

    test("50 films at first, the rest at a press", async ({ page }) => {
      await open(page, films);
      expect(await shown(page)).toEqual(cut(ranked));
      await page.getByRole("button", { name: say("Show all", "عرض الكل") }).click();
      expect(await shown(page)).toEqual(ids(ranked));
      await expect(page.locator(`a[href$="/film/${ranked[50].film.id}/"]`)).toBeFocused(); // a keyboard goes on from the 51st
    });

    test("films are ticked, five at most, and taken to Compare", async ({ page }) => {
      await open(page, films);
      const tray = page.getByRole("region", { name: say("Films to compare", "أفلام المقارنة") }),
        five = ranked.slice(0, 5),
        box = (run: Run) => page.getByRole("checkbox", { name: `${say("Compare", "قارن")} ${title(run.film, lang)}`, exact: true });
      await expect(tray).toBeHidden();
      for (const run of five) await box(run).check();
      await expect(box(ranked[5])).toBeDisabled();
      await tray.getByRole("button", { name: `${say("Remove", "إزالة")} ${title(five[0].film, lang)}`, exact: true }).click();
      await expect(box(five[0])).not.toBeChecked();
      await expect(box(ranked[5])).toBeEnabled();
      await expect(tray.getByRole("button")).toHaveCount(4);
      await expect(tray.getByRole("button").first()).toBeFocused();
      await page.reload(); // the ticks are in the address
      await expect(box(five[1])).toBeChecked();
      await tray.getByRole("link", { name: `${say("Compare", "قارن")} ${count(4, "film", lang)}` }).click();
      await expect(page).toHaveURL(
        `/${lang}/compare/?f=${encodeURIComponent(five[1].id)}&vs=${five
          .slice(2)
          .map((run) => encodeURIComponent(run.id))
          .join("%2C")}`,
      );
      await expect(page.locator("#films li").first()).toContainText(title(five[1].film, lang));
    });

    test("the lists are whole with scripts off, and offer nothing that needs one", async ({ browser, baseURL }) => {
      for (const viewport of [DESKTOP, PHONE]) {
        const page = await (await browser.newContext({ baseURL, javaScriptEnabled: false, viewport })).newPage();
        for (const [name, list] of [
          ["films", ranked],
          ["saudi-films", saudis],
        ] as const) {
          await page.goto(`/${lang}/${name}/`);
          expect(await shown(page)).toEqual(ids(list));
          await expect(page.locator("main :is(input, select, .tray):visible, main button:not(.mark, thead button):visible")).toHaveCount(0);
        }
        await page.context().close();
      }
    });

    test("the Saudi page opens on their share of the market and on when each film opened", async ({ page }) => {
      const [got] = await read(page, [`/${lang}/saudi-films/`], (doc, { seen, href, style, each }) => ({
        says: seen(doc.querySelector(".saudi .lead")),
        facts: each(doc, ".facts dd", seen),
        months: each(doc, ".plot ol li", (li) => [li.getAttribute("title"), +style(li.querySelector("i"), "--v")!, li.querySelector("i")!.classList.contains("thin")]),
        years: each(doc, ".plot:not(.dots) ul li", seen),
        passed: seen(doc.querySelector(".two > div:last-child h3")),
        dots: each(doc, ".field a", (a) => [href(a), a.getAttribute("aria-label"), +style(a, "--y")!]),
        opened: each(doc, ".dots ul li b", seen),
      }));
      const own = (r: (typeof reports)[number]) => r.entries.filter(({ country }) => country.value === "SA");
      const share = (of: typeof reports) =>
        (100 * total(of.flatMap(own).map((e) => e.week_revenue.value!))) / total(of.map((r) => r.revenue.value!));
      const whole = (value: number) => pct(value > 0 && value < 0.5 ? "<1" : Math.round(value), lang);
      const keys = [...new Set(weeks.map((w) => w.month))].sort(),
        held = (key: string) => reports.filter((r) => r.month.startsWith(key)),
        shares = keys.map((key) => (held(key).length ? share(held(key)) : null)),
        roof = 20 * Math.ceil(Math.max(...shares.map((v) => v ?? 0)) / 20);
      const years = [...new Set(keys.map((key) => key.slice(0, 4)))],
        monthsOf = (y: string) => keys.filter((key) => key.startsWith(y)).length;
      const now = byCountry(latest.end_date),
        then = byCountry(...yearBefore());
      for (const { all, everything } of [now, then]) expect(got.says).toContain(whole((100 * all("SA")) / everything));
      expect(got.years).toEqual(years.map((y) => (monthsOf(y) > 2 ? `${y} ${whole(share(held(y)))}` : y)));
      expect(got.months).toEqual(
        keys.map((key, i) => [
          `${month(+key.slice(5), lang)} ${key.slice(0, 4)}: ${shares[i] === null ? say("no report", "لا تقرير") : whole(shares[i])}`,
          expect.closeTo((shares[i] ?? 4) / roof, 3),
          held(key).length * 2 < slots(key),
        ]),
      );
      const with_ = reports.filter((r) => own(r).length).length;
      expect(got.facts[1]).toBe(
        `${say(`${with_} of ${reports.length}`, `${with_} من ${reports.length}`)} ${say(`number 1 in ${reports.filter((r) => r.entries[0].country.value === "SA").length}`, `في المركز الأول ${reports.filter((r) => r.entries[0].country.value === "SA").length} مرة`)}`,
      );
      // a film opened on the Thursday of its first week, counted back from the week its first report prints
      const opened = saudis.map(({ rows }) => addDays(rows[0].end, 7 * (1 - rows[0].entry.weeks_in_release.value!) - 2).slice(0, 7));
      const made = saudis.map((run) => shapes.get(run)!.total),
        top = 2e7 * Math.ceil(made[0] / 2e7),
        good = opened.filter((_, i) => made[i] >= 1e7);
      expect(got.dots).toEqual(
        saudis.map(({ film, last }, i) => {
          const f = last.entry.cum_revenue,
            text = num(f.value!, lang, f.precision) + (last.end < latest.end_date ? "+" : "");
          return [
            `/${lang}/film/${film.id}/`,
            `${title(film, lang)}, ${month(+opened[i].slice(5), lang)} ${opened[i].slice(0, 4)}: ${text}`,
            expect.closeTo(made[i] / top, 3),
          ];
        }),
      );
      expect(got.opened).toEqual(Array.from({ length: 12 }, (_, i) => String(opened.filter((key) => +key.slice(5) === i + 1).length)));
      expect(got.passed).toMatch(new RegExp(`^${good.length} .*${saudis.length} .* ${new Set(good.map((key) => key.slice(5))).size} `));
    });
  });

test("the address keeps the list: a reload, a link and the other language open the same one", FIREFOX, async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, "/en/films/");
  await page.getByRole("combobox", { name: "Sort by" }).selectOption("tickets");
  await page.getByRole("button", { name: "Descending order, reverse it" }).click();
  await page.getByRole("combobox", { name: "Country" }).selectOption("SA");
  await page
    .getByRole("checkbox", { name: /^Compare / })
    .first()
    .check();
  const list = await shown(page),
    { search } = new URL(page.url());
  expect(list).toEqual(ids(saudis.toSorted((a, b) => shapes.get(a)!.tickets - shapes.get(b)!.tickets)).slice(0, 50));
  await expect(page.locator("tbody tr:visible td.tickets").first()).toBeVisible(); // a phone shows the figure the list is sorted by
  await page.reload();
  expect(await shown(page)).toEqual(list);
  await page.locator("a[data-lang]").click();
  await expect(page).toHaveURL(`/ar/films/${search}`);
  await page.waitForLoadState(); // the address changes before the new page's script orders its list
  expect(await shown(page)).toEqual(list);
  await expect(page.locator("tbody input:checked")).toHaveCount(1);
});
