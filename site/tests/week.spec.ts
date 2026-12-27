// Home and every week page: the strip of weeks, the market, the split bar and the top 10.
import { addDays, countryName, fig, lastCheck, month, pct, sar, share, sum, weekLabel, weekRange } from "../src/lib/fmt";
import { read } from "./documents";
import { eachOf } from "./layout";
import { ALL, expect, open, PHONE, SAFARI, test, type Locator, type Page } from "./reader";
import {
  at,
  byCountry,
  figure,
  first,
  LANGS,
  lastChecked,
  latest,
  marked,
  marks,
  moved,
  onItsName,
  partOf,
  reportOf,
  reports,
  runs,
  silent,
  sourceOf,
  title,
  total,
  valuesMarked,
  weeks,
  type Row,
} from "./truth";

const runOf = new Map(runs.map((run) => [run.id, run]));
const middle = reports[Math.floor(reports.length / 2)].end_date;
/** A week whose tickets rank its films otherwise than its revenue. */
const reordered = reports.findLast((r) => r.entries.some((e, i) => i && e.week_tickets.value! > r.entries[i - 1].week_tickets.value!))!;
const pressed = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-end"));

for (const lang of LANGS)
  test.describe(lang, () => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      week = (end: string) => `/${lang}/week/${end}/`,
      comma = say(", ", "، ");
    const none = say("no report on the Commission's pages", "لا يوجد تقرير في صفحات الهيئة"),
      before1 = say("before the first report", "قبل أول تقرير");

    test("the page of every report prints that report", async ({ page }) => {
      const pages = await read(page, [`/${lang}/`, ...reports.map((r) => week(r.end_date))], (doc, { seen, marks, fig, change, href, style, each }) => ({
        name: [seen(doc.querySelector("h1")), seen(doc.querySelector(".week .note"))],
        doubts: marks(doc.querySelector(".week")!),
        described: doc.querySelector("meta[name=description]")!.getAttribute("content"),
        revenue: fig(doc.querySelector(".hero .big")),
        change: change(doc.querySelector(".hero > .dlt")) ?? seen(doc.querySelector(".hero > small")),
        years: each(doc, ".years li", (li) => [
          li.querySelector(".fig") ? fig(li.querySelector(".fig")) : seen(li),
          href(li.querySelector("a")),
          seen(li)!.match(/\d{4}/)![0],
        ]),
        facts: each(doc, ".market dd", (dd) => [fig(dd.querySelector(".fig")), change(dd.querySelector(".dlt:not(.was)")) ?? seen(dd.querySelector(".was"))]),
        saudi: doc.querySelector(".was > span")?.className.split(" ")[0] ?? null,
        cut: each(doc, ".market + .split > li", (li) => [
          seen(li.querySelector("bdi")),
          seen(li.querySelector(".words b")),
          +style(li, "--v")!,
          li.classList.contains("fill"),
          href(li.querySelector("a")),
        ]),
        countries: each(doc, "section:last-of-type .split > li", (li) => [seen(li.querySelector("bdi")), seen(li.querySelector(".words b"))]),
        tables: each(doc, "table[data-by]", (table) =>
          each(table, "tbody tr", (tr) => ({
            place: seen(tr.querySelector(".rank b")),
            move: seen(tr.querySelector(".rank :is(small, .dlt)")),
            way: tr.querySelector(".rank .dlt")?.classList[1] ?? null,
            film: fig(tr.querySelector(".name")),
            to: href(tr.querySelector(".open")),
            about: each(tr, ".about .fig", fig),
            saudi: !!tr.querySelector(".ctry.sa"),
            week: fig(tr.querySelector(".main")),
            change: change(tr.querySelector(".change .dlt")),
            more: each(tr, ".more .fig", fig),
            source: href(tr.querySelector(".source a")) ?? seen(tr.querySelector(".source")),
            run: !!tr.querySelector(".run svg"),
            button: tr.querySelector("summary")!.getAttribute("aria-label"),
          })),
        ),
      }));
      for (const [i, r] of [latest, ...reports].entries()) expect(pages[i], `${r.end_date}${i ? "" : ", on the home page"}`).toEqual(printed(r));
    });
    /** A report as its page prints it. */
    function printed(r: (typeof reports)[number]) {
      const { end_date: end, entries } = r,
        market = fig(r.revenue),
        last = reportOf.get(addDays(end, -7)),
        value = (name: string) => figure([end, name], lang, name === "revenue");
      const top = sum(entries.map((e) => fig(e.week_revenue))),
        rest = { value: market.value - top.value, precision: market.precision + top.precision };
      const films = [
        ...entries.map((e) => ({
          name: title(runOf.get(e.run_id)!.film, lang),
          part: fig(e.week_revenue),
          saudi: e.country.value === "SA",
          to: `/${lang}/film/${e.film_id}/`,
        })),
        { name: say("Other films", "أفلام أخرى"), part: rest, saudi: false, to: null },
      ];
      const saudiShare = (of: typeof r) => {
        const add = (saudi: boolean) => sum(of.entries.filter((e) => (e.country.value === "SA") === saudi).map((e) => fig(e.week_revenue)));
        return share(add(true), add(false));
      };
      const now = saudiShare(r),
        was = last && saudiShare(last),
        points = (s: typeof now) => (s.pct === null ? "≈" : "") + pct(Math.round(s.value), lang);
      const { codes, all } = byCountry(end),
        everything = total(codes.map(all));
      const row = (entry: (typeof entries)[number], place: number, by: "week_revenue" | "week_tickets") => {
        const self: Row = { end, report: r, entry },
          { film, rows } = runOf.get(entry.run_id)!,
          old = last?.entries.find((e) => e.run_id === entry.run_id),
          climbed = old ? old.rank - entry.rank : 0;
        const [other, sum] = by === "week_revenue" ? (["week_tickets", "cum_revenue"] as const) : (["week_revenue", "cum_tickets"] as const),
          ranks = by === "week_revenue";
        const arrived = rows[0].end !== end ? say("Back", "عاد") : entry.first_reported_week ? null : say("New", "جديد"),
          rating = [at(self, "rating")],
          doubts = marks(rating, lang);
        return {
          place: String(ranks ? entry.rank : place),
          way: ranks && climbed ? (climbed > 0 ? "up" : "down") : null,
          move: !ranks || !last ? null : !old ? arrived : climbed ? String(Math.abs(climbed)) : null,
          film: marked(title(film, lang), [[end, `entries/${entry.rank}`], at(self, "title")], lang),
          to: `/${lang}/film/${film.id}/`,
          saudi: entry.country.value === "SA",
          about: [
            marked(countryName(entry.country.value, lang), [at(self, "country")], lang),
            marked(`${say("Week", "الأسبوع")} ${entry.weeks_in_release.value}`, [at(self, "weeks_in_release")], lang),
            ...(entry.rating.value || doubts.length ? [marked(entry.rating.value ?? "–", rating, lang)] : []),
          ],
          week: figure(at(self, by), lang),
          change: old ? moved(entry[by], old[by], lang) : null,
          more: [figure(at(self, other), lang), figure(at(self, sum), lang)],
          source: sourceOf(r, entry.week_revenue) ?? say("Original currently unavailable", "الأصل غير متاح حاليًا"),
          run: rows[0].end !== end,
          // a phone's closed row leaves two figures out: its button says when one of them is in doubt
          button: `${say("More about", "المزيد عن")} ${title(film, lang)}${marks([at(self, other), at(self, sum)], lang).some((mark) => mark.startsWith("red")) ? say(" (a figure is not verified)", " (رقم غير مؤكد)") : ""}`,
        };
      };
      const table = (by: "week_revenue" | "week_tickets") =>
        entries.toSorted((a, b) => b[by].value! - a[by].value! || a.rank - b.rank).map((entry, i) => row(entry, i + 1, by));
      return {
        name: [weekLabel(r, lang), weekRange(end, lang)],
        doubts: marks(onItsName(end), lang),
        described: expect.stringContaining(sar(market.value, lang, market.precision)),
        revenue: value("revenue"),
        change: last
          ? moved(r.revenue, last.revenue, lang, say("vs last week", "عن الأسبوع الماضي"))
          : say("Last week: ", "الأسبوع الماضي: ") + (r === first ? before1 : none),
        years: Array.from({ length: 9 }, (_, n) => [addDays(end, -364 * (n + 1)), +end.slice(0, 4) - n - 1] as const)
          .filter(([then]) => then >= first.end_date)
          .map(([then, year]) => (reportOf.has(then) ? [figure([then, "revenue"], lang), week(then), String(year)] : [`${year}: ${none}`, null, String(year)])),
        facts: [
          [value("tickets"), last ? moved(r.tickets, last.tickets, lang) : null],
          [value("films_screened"), last ? moved(r.films_screened, last.films_screened, lang) : null],
          [
            marked(
              points(now),
              entries.filter((e) => e.country.value === "SA").map((e) => [end, `entries/${e.rank}/week_revenue`]),
              lang,
            ),
            was ? `${say("was", "كانت")} ${points(was)}` : null,
          ],
        ],
        saudi: !was || points(now) === points(was) ? null : now.lo > was.hi ? "up" : now.hi < was.lo ? "down" : null, // said only when the rounding allows it
        cut: films
          .filter(({ part }) => part.value > 0)
          .map(({ name, part, saudi, to }) => {
            const wide = (100 * part.value) / market.value,
              { pct: whole } = partOf(part, market);
            return [name, whole === null ? "" : pct(whole || "<1", lang), expect.closeTo(wide, 1), saudi, wide >= 8.5 ? to : null]; // a link has 24 px on the narrowest phone
          }),
        countries: codes
          .filter(all)
          .map((code) => [code === "XX" ? say("Other", "دول أخرى") : countryName(code, lang), pct(Math.round((100 * all(code)) / everything) || "<1", lang)]),
        tables: [table("week_revenue"), table("week_tickets")],
      };
    }

    test("the strip holds every week, as tall as its market", async ({ page }) => {
      const top = Math.max(...reports.map((r) => r.revenue.value!)),
        ends = [latest.end_date, first.end_date, ...silent.slice(0, 1)];
      const tall = (end: string) => (reportOf.has(end) ? `${((100 * reportOf.get(end)!.revenue.value!) / top).toFixed(1)}%` : null);
      const strips = await read(page, ends.map(week), (doc, { href, style, each }) => ({
        steps: each(doc, ".step[href]", href),
        open: each(doc, "[data-end][aria-current=page]", href),
        stops: each(doc, "[data-end][tabindex='0']", href),
        bars: each(doc, "[data-skyline] a", (a) => ({
          to: href(a),
          name: a.getAttribute("aria-label"),
          month: a.querySelector("small")?.textContent ?? null,
          height: style(a.querySelector(".bars"), "--v"),
          before: style(a.querySelector(".before"), "--v"),
          stub: !!a.querySelector(".none"),
        })),
      }));
      const bars = weeks
        .map((w, i) => {
          const { end_date: end } = w,
            r = reportOf.get(end),
            named = weeks[i - 1]?.month !== w.month,
            m = +w.month.slice(5);
          const doubts = !r
            ? ""
            : marks([[end, "revenue"]], lang)
                .filter((mark) => !mark.startsWith("grey"))
                .map((mark) => mark.split(": ")[1])
                .join(comma);
          const says = r ? sar(r.revenue.value!, lang, r.revenue.precision) + (doubts && ` (${doubts})`) : none;
          return {
            to: week(end),
            name: `${weekLabel(w, lang)}${comma}${weekRange(end, lang)}: ${says}`,
            height: tall(end),
            before: tall(addDays(end, -364)),
            stub: !r,
            month: named ? month(m, lang, true) + (i === 0 || m === 1 ? ` ${w.month.slice(0, 4)}` : "") : null,
          };
        })
        .reverse();
      for (const [i, end] of ends.entries()) {
        const steps = [...(end > first.end_date ? [addDays(end, -7)] : []), ...(end < latest.end_date ? [addDays(end, 7)] : [])];
        expect(strips[i], end).toEqual({ steps: steps.map(week), open: [week(end)], stops: [week(end)], bars });
      }
    });

    test("a week with no report says only what the Commission's pages hold", async ({ page }) => {
      const pages = await read(page, silent.map(week), (doc, { seen, fig, href, each }) => ({
        name: [seen(doc.querySelector("h1")), seen(doc.querySelector(".week .note"))],
        says: seen(doc.querySelector("main section h2")),
        checked: seen(doc.querySelector("main section .note")),
        figures: doc.querySelectorAll("table, .hero").length,
        near: each(doc, "main section li", (li) => [href(li.querySelector("a")), fig(li.querySelector(".fig"))]),
      }));
      for (const [i, end] of silent.entries())
        expect(pages[i], end).toEqual({
          name: [
            weekLabel(
              weeks.find((w) => w.end_date === end)!,
              lang,
            ),
            weekRange(end, lang),
          ],
          figures: 0,
          says: say("No report for this week on the Commission's pages", "لا يوجد تقرير لهذا الأسبوع في صفحات الهيئة"),
          checked: expect.stringContaining(lastCheck(lastChecked, lang)),
          near: [reports.findLast((r) => r.end_date < end)!, reports.find((r) => r.end_date > end)!].map((r) => [
            week(r.end_date),
            figure([r.end_date, "revenue"], lang, true),
          ]),
        });
    });

    test("a phone's first screen holds the week, its market and films 1 to 3, whatever the week and their names", SAFARI, async ({ page, browserName }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width: 390, height: 664 }); // an iPhone 16 with Safari's bars
      await page.clock.setFixedTime(new Date(`${addDays(latest.end_date, 1)}T12:00:00+03:00`)); // no word yet that a report is awaited, which takes a line
      await open(page, `/${lang}/`);
      const over: string[] = [],
        third = page.locator("table[data-by=week_revenue] tr[data-rank='3']");
      await eachOf(
        page,
        reports.slice(browserName === "chromium" ? 0 : -10).map((r) => week(r.end_date)),
        async (path) => {
          for (const names of ["its own names", "names that never end"]) {
            if (names !== "its own names")
              await page.locator("table[data-by=week_revenue] .name bdi").evaluateAll(
                (all, name) =>
                  all.forEach((el) => {
                    el.textContent = name.repeat(4);
                  }),
                say("A very long title ", "حكاية طويلة جدًا "),
              );
            const bottom = await third.evaluate((row) => row.getBoundingClientRect().bottom);
            if (bottom > 664) over.push(`${path} with ${names}: ${bottom - 664} px`);
          }
        },
      );
      expect(over).toEqual([]);
    });

    test("the arrow keys walk the strip as the page reads", ALL, async ({ page }) => {
      await open(page, week(middle));
      const open_ = page.locator("[data-skyline] [aria-current]");
      await expect
        .poll(() =>
          open_.evaluate((bar) => {
            // the strip opens at its week
            const { left, right } = bar.getBoundingClientRect(),
              strip = bar.closest("[data-skyline]")!.getBoundingClientRect();
            return left >= strip.left && right <= strip.right;
          }),
        )
        .toBe(true);
      await open_.focus();
      const later = say("ArrowRight", "ArrowLeft"),
        earlier = say("ArrowLeft", "ArrowRight");
      for (const [key, end] of [
        [later, addDays(middle, 7)],
        [earlier, middle],
        [earlier, addDays(middle, -7)],
        ["End", latest.end_date],
        [later, latest.end_date],
        ["Home", first.end_date],
      ]) {
        await page.keyboard.press(key);
        expect(await pressed(page), key).toBe(end);
        await expect(page.locator("[data-skyline] [tabindex='0']")).toHaveAttribute("data-end", end); // one Tab stop
      }
      const taken = await page.evaluate(
        () => !document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true, cancelable: true })),
      );
      expect(taken, "Alt with an arrow is the browser's Back").toBe(false);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(week(first.end_date));
    });

    test("Tickets ranks the week by tickets, with a click, a key or no script", async ({ page, browser, baseURL }) => {
      const quiet = await (await browser.newContext({ baseURL, javaScriptEnabled: false })).newPage();
      for (const reader of [page, quiet]) {
        await reader.goto(week(reordered.end_date));
        const names = reader.locator("table:visible .name bdi"),
          order = (by: "week_revenue" | "week_tickets") =>
            reordered.entries.toSorted((a, b) => b[by].value! - a[by].value! || a.rank - b.rank).map((e) => title(runOf.get(e.run_id)!.film, lang));
        await expect(names).toHaveText(order("week_revenue"));
        await reader.getByRole("radio", { name: say("Tickets", "التذاكر") }).check();
        await expect(names).toHaveText(order("week_tickets"));
        await reader.keyboard.press("ArrowLeft");
        await expect(names).toHaveText(order("week_revenue"));
      }
      await quiet.context().close();
    });
  });

test("a row leads to its film, and its source to the report", ALL, async ({ page }) => {
  await open(page, "/en/");
  const row = page.locator("tr[data-rank='2']:visible"),
    film = `/en/film/${latest.entries[1].film_id}/`,
    source = sourceOf(latest, latest.entries[1].week_revenue);
  const press = async (part: Locator) => {
    const { x, y, width, height } = (await part.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
  };
  await press(row.locator(".main")); // far from the name
  await expect(page).toHaveURL(film);
  await page.goBack();
  await page.route(source!, (route) => route.fulfill({ body: "the report" }));
  await press(row.locator(".source a"));
  await expect(page).toHaveURL(source!);
});

test.describe("on a phone", () => {
  test.use({ viewport: PHONE, hasTouch: true });
  test("a row's button opens the figures it leaves out, and says when one is in doubt", ALL, async ({ page }) => {
    const hidden = valuesMarked("red").find(([, path]) => /cum_revenue|week_tickets/.test(path));
    test.skip(!hidden, "no open check on a figure a phone leaves out");
    const [end, path] = hidden!,
      rank = +path.split("/")[1],
      { film_id } = reportOf.get(end)!.entries[rank - 1];
    await open(page, `/en/week/${end}/`);
    const row = page.locator(`tr[data-rank='${rank}']:visible`),
      dot = (of: number) => page.locator(`tr[data-rank='${of}']:visible summary`).evaluate((el) => getComputedStyle(el, "::before").backgroundColor);
    const red = await row
      .locator(".mark.red")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await dot(rank), "a red dot on the button").toBe(red);
    expect(await dot(rank === 1 ? 2 : 1), "and on no other").not.toBe(red);
    await expect(row.locator(".more")).toHaveCount(3);
    for (const more of await row.locator(".more").all()) await expect(more).toBeHidden();
    await row.locator("summary").tap();
    for (const more of await row.locator(".more").all()) await expect(more).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/en/week/${end}/`);
    await row.locator(".pbox").tap({ force: true });
    await expect(page).toHaveURL(`/en/film/${film_id}/`);
  });
});

test("a page that has waited ten days says the next report is awaited", async ({ page }) => {
  for (const [days, seen] of [
    [9, false],
    [12, true],
  ] as const) {
    await page.clock.setFixedTime(new Date(`${addDays(latest.end_date, days)}T12:00:00+03:00`));
    await page.route("**/en/", async (route) => {
      // as the page was built, before that day
      const answer = await route.fetch();
      await route.fulfill({
        response: answer,
        body: (await answer.text()).replace(/<p class="note"( hidden)? data-awaited/, '<p class="note" hidden data-awaited'),
      });
    });
    await page.goto("/en/");
    await expect(page.locator("[data-awaited]")).toBeVisible({ visible: seen });
  }
});
