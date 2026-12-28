// Compare: what it may claim of films at the same week of their runs, how a reader works it, and its address.
import { addDays, change, day, fig, num, over, pct, sar, sum, type Bounds, type Fig, type Lang } from "../src/lib/fmt";
import { see } from "./documents";
import { faultsOf } from "./layout";
import { ALL, DESKTOP, expect, open, PHONE, SAFARI, test, type Page } from "./reader";
import { at, highest, isFloor, LANGS, latest, marked, marks, moved, reportOf, runs, shape, title, valuesMarked, weekOfRun, type Row, type Run } from "./truth";

type Name = "week_revenue" | "week_tickets" | "cum_revenue" | "cum_tickets";
const n = (row: Row) => row.entry.weeks_in_release.value!,
  total = (run: Run) => run.last.entry.cum_revenue.value!,
  showing = (run: Run) => run.last.end === latest.end_date;
const biggest = runs.toSorted((a, b) => total(b) - total(a)),
  over_ = biggest.filter((run) => !showing(run)),
  now = biggest.filter(showing);
/** The latest week of run every film has, else the first film's latest. */
const shared = (films: Run[]) => n(films[0].rows.findLast((row) => films.every((run) => weekOfRun(run, n(row)))) ?? films[0].last);
const kind = (a: Row, b: Row, name: Name) => change(fig(a.entry[name]), fig(b.entry[name])).kind;
/** Two finished films whose totals at their shared week differ by less than the rounding. */
const [near, nearer] = over_
  .slice(0, 60)
  .flatMap((a, i) => over_.slice(i + 1, 60).map((b) => [a, b]))
  .find((pair) => {
    const [x, y] = pair.map((run) => weekOfRun(run, shared(pair)));
    return x && y && kind(x, y, "cum_revenue") === "unclear";
  })!;
const doubted = valuesMarked("red").map(([end, path]) =>
  runs.find((run) => run.rows.some((row) => row.end === end && path.startsWith(`entries/${row.entry.rank}/`)))!,
)[0];
const broken = highest(runs, (run) => n(run.last) - n(run.rows[0]) + 1 - run.rows.length),
  brief = over_.find((run) => run.rows.length === 1)!;
const query = (films: Run[]) =>
  `?${new URLSearchParams({
    f: films[0].id,
    ...(films.length > 1 && {
      vs: films
        .slice(1)
        .map((run) => run.id)
        .join(","),
    }),
  })}`;
/** Comparisons in every state the data holds: ended, too close, still showing, in doubt, with weeks missing, alone. */
const CASES: Record<string, Run[]> = {
  "three that ended": over_.slice(0, 3),
  "two too close to call": [near, nearer],
  "one still showing": [now[0], over_[0]],
  "one in doubt": [...new Set([doubted ?? over_[1], over_[0]])],
  "one with weeks missing": [over_[0], broken, brief],
  "one alone": [over_[1]],
};
const VIEWS = [
  ["", "cum_revenue"],
  ["&m=tix", "cum_tickets"],
  ["&k=wk", "week_revenue"],
  ["&m=tix&k=wk", "week_tickets"],
] as const;
async function compare(page: Page, lang: Lang, search: string) {
  await open(page, `/${lang}/compare/${search}`);
  await expect(page.locator("#waiting")).toHaveCount(0);
}
const films = (page: Page) => page.locator("#films li").evaluateAll((all) => all.map((li) => (li as HTMLElement).dataset.film));

for (const lang of LANGS)
  test.describe(lang, () => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      name = (run: Run) => title(run.film, lang),
      amount = (f: Fig, of: Name) => (of.endsWith("revenue") ? sar : num)(f.value, lang, f.precision);
    const counted = (row: Row, of: Name) => [at(row, of), at(row, "weeks_in_release"), [row.end, `entries/${row.entry.rank}`] as [string, string]];

    test("the race says what the reports allow, and no more", async ({ page }) => {
      for (const [what, chosen] of Object.entries(CASES))
        for (const [view, of] of VIEWS) {
          await compare(page, lang, `${query(chosen)}${view}`);
          const own = shared(chosen),
            end = Math.max(...chosen.map((run) => n(run.last))),
            others = what === "one with weeks missing" ? Array.from({ length: end }, (_, i) => i + 1) : [1, end];
          for (const week of [own, ...(view ? [] : others.filter((week) => week !== own))]) {
            // it opens at `own` by itself
            if (week !== own) await page.locator("#slider").fill(String(week));
            const here = `${what}, ${view || "revenue"}, week ${week}`;
            const got = await see(page, (doc, { seen, marks, fig, change, href, style, each }) => ({
              heard: doc.querySelector("#chart svg")!.getAttribute("aria-label"),
              week: seen(doc.querySelector("#week")),
              says: seen(doc.querySelector("#sentence")),
              doubts: marks(doc.querySelector("#sentence")!),
              reports: each(doc, "#basis a", href),
              films: each(doc, "#films li", (li) => ({
                name: seen(li.querySelector(".who a")),
                to: href(li.querySelector(".who a")),
                value: fig(li.querySelector(".value")),
                change: change(li.querySelector(".change .dlt")),
                note: fig(li.querySelector("p")),
                bar: li.querySelector("i") && +style(li.querySelector("i"), "--v")!,
              })),
            }));
            const rows = chosen.map((run) => weekOfRun(run, week)),
              top = Math.max(...rows.map((row) => row?.entry[of].value ?? 0)),
              [mine] = rows;
            const verdict = sentence(chosen, week, of);
            expect({ ...got, says: told(got.says!, verdict) }, here).toEqual({
              heard: expect.stringContaining(`${chosen.map(name).join(say(", ", "، "))}: `),
              week: `${say("Week", "الأسبوع")} ${week}`,
              says: verdict.says,
              doubts: verdict.doubts,
              reports: [...new Set(rows.flatMap((row) => row?.end ?? []))].sort().map((end) => `/${lang}/week/${end}/`),
              films: chosen.map((run, i) => {
                const row = rows[i],
                  field = row?.entry[of];
                return {
                  name: name(run),
                  to: `/${lang}/film/${run.film.id}/`,
                  value: field ? [amount(fig(field), of), ...marks(counted(row, of), lang)].join(" | ") : "–",
                  change: i && row && mine ? moved(field!, mine.entry[of], lang, "", "films") : null,
                  note: note(run, week, of),
                  bar: field ? expect.closeTo(Math.max(1, (100 * field.value!) / top), 1) : null,
                };
              }),
            });
          }
        }
    });
    /** The verdict: the first film against the strongest of the others at that week. `{gap}` stands for the gap. */
    function sentence([judged, ...others]: Run[], week: number, of: Name): { says: string; doubts: string[]; gap?: Fig } {
      const row = weekOfRun(judged, week),
        a = name(judged),
        rivals = others.flatMap((run) => {
          const row = weekOfRun(run, week);
          return row ? [{ run, row }] : [];
        });
      if (!row) return { says: say(`${a} has no figure in week ${week}.`, `لا رقم لـ${a} في الأسبوع ${week}.`), doubts: [] };
      const when = of.startsWith("cum") ? say(`through week ${week}`, `حتى الأسبوع ${week}`) : say(`in week ${week}`, `في الأسبوع ${week}`),
        unit = of.endsWith("tickets") ? say(" tickets", " تذكرة") : "";
      if (!rivals.length) return { says: `${a}: ${amount(fig(row.entry[of]), of)}${unit} ${when}`, doubts: [] };
      const rival = highest(rivals, (one) => one.row.entry[of].value!),
        b = name(rival.run),
        way = kind(row, rival.row, of),
        mine = fig(row.entry[of]),
        theirs = fig(rival.row.entry[of]);
      const doubts = marks(
        [row, rival.row].flatMap((one) => [at(one, of), at(one, "weeks_in_release")]),
        lang,
      );
      if (way === "unclear")
        return { says: `${say(`${a} and ${b} are too close to call`, `${a} و${b} متقاربان، والتقريب لا يحسم أيّهما أعلى`)} ${when}`, doubts };
      const order = way === "up" ? say(`${a} leads ${b}`, `${a} يتقدّم على ${b}`) : say(`${a} trails ${b}`, `${a} يتأخر عن ${b}`);
      return {
        says: `${order} ${say("by about", "بفارق نحو")} {gap}${unit} ${when}`,
        doubts,
        gap: { value: Math.abs(mine.value - theirs.value), precision: Math.max(mine.precision, theirs.precision, 1) },
      };
    }
    /** The sentence with its gap taken out, when that is right: as near as the coarser of the two roundings, and with no digit beyond it. */
    function told(text: string, { says, gap }: ReturnType<typeof sentence>) {
      const [before, after] = says.split("{gap}"),
        [, digits, unit] = /([\d.]+) ?(M|K|مليون|ألف)?/.exec(text.slice(before.length)) ?? [],
        scale = { M: 1e6, K: 1e3, مليون: 1e6, ألف: 1e3 }[unit] ?? 1;
      const right =
        gap &&
        text.startsWith(before) &&
        text.endsWith(after) &&
        Math.abs(Number(digits) * scale - gap.value) <= gap.precision &&
        scale / 10 ** (digits.split(".")[1]?.length ?? 0) >= gap.precision;
      return right ? says : text;
    }
    /** What stands under a film: where its run went after that week. */
    function note(run: Run, week: number, of: Name) {
      const row = weekOfRun(run, week),
        { last } = run,
        first = run.rows[0],
        ended = !showing(run),
        left = reportOf.has(addDays(last.end, 7)),
        on = (end: string) => day(end, lang, true);
      if (!row) {
        if (week < n(first)) return say(`first reported in week ${n(first)}`, `أول ظهور في الأسبوع ${n(first)}`);
        if (week < n(last))
          return reportOf.has(addDays(first.end, 7 * (week - n(first))))
            ? say("outside the top 10 that week", "خارج أعلى 10 ذلك الأسبوع")
            : say("no report that week", "لا تقرير ذلك الأسبوع");
        return !ended
          ? say("not this far yet", "لم يبلغ هذا الأسبوع بعد")
          : left
            ? say(`left the top 10 after week ${n(last)}`, `خرج من أعلى 10 بعد الأسبوع ${n(last)}`)
            : say(`last reported in week ${n(last)}; the weeks after have no report`, `آخر ظهور في الأسبوع ${n(last)}، ولا تقارير للأسابيع التالية`);
      }
      const doubts: string[] = [],
        parts: string[] = [],
        all = of.endsWith("revenue") ? "cum_revenue" : "cum_tickets";
      if (n(last) > week) {
        const figure = amount(fig(last.entry[all]), all) + (ended ? "+" : "");
        parts.push(say(`went on to ${figure} by week ${n(last)}`, `وصل إلى ${figure} حتى الأسبوع ${n(last)}`), on(last.end));
        doubts.push(...marks([at(last, all)], lang));
      } else
        parts.push(
          !ended
            ? say("its latest week", "آخر أسابيعه")
            : left
              ? say("its last week in the top 10", "آخر أسبوع له في أعلى 10")
              : say("its last reported week", "آخر أسبوع منشور له"),
          on(row.end),
        );
      return [parts.join(" · "), ...doubts].join(" | ");
    }

    test("the key numbers are the reports', and name no leader too early", async ({ page }) => {
      for (const [what, chosen] of Object.entries(CASES)) {
        await compare(page, lang, query(chosen));
        const got = await see(page, (doc, { seen, marks, change, href, each }) =>
          each(doc, "#keys tbody tr:not(.group)", (tr) =>
            each(tr, "td", (td) =>
              td.querySelector(".value")
                ? [
                    seen(td.querySelector(".value"))!.replace("◆", "").trim(),
                    ...marks(td),
                    td.querySelector(".value i") ? "◆" : "",
                    change(td.querySelector(".change .dlt")) ?? "",
                    ...each(td, "small a", href),
                  ].join(" | ")
                : "–",
            ),
          ),
        );
        const ended = !chosen.some(showing),
          shapes = chosen.map((run) => ({ run, ...shape(run) })),
          money = (f: Fig) => sar(f.value, lang, f.precision);
        type Cell = { text: string; value: number; from: ReturnType<typeof at>[]; size?: Fig | Bounds; reports?: string[] } | null;
        const printed = (row: Row | undefined, name: Name, more: "weeks_in_release"[] = []): Cell => {
          const f = row && fig(row.entry[name]);
          return f
            ? {
                text: name === "cum_tickets" ? num(f.value, lang, f.precision) : money(f),
                value: f.value,
                size: f,
                from: [at(row, name), ...more.map((other) => at(row, other))],
              }
            : null;
        };
        const share = ({ value }: Bounds) => pct((100 * value).toFixed(value < 0.1 ? 1 : 0), lang),
          week = (row: Row) => fig(row.entry.week_revenue);
        const line = (of: (s: (typeof shapes)[number]) => Cell, { final = false, low = false, still = false } = {}) => {
          const cells = shapes.map(of),
            known = cells.flatMap((cell) => cell ?? []),
            ranked = known.length > 1 && (ended || !final);
          const best = ranked ? known.reduce((a, b) => ((low ? b.value < a.value : b.value > a.value) ? b : a)).text : null;
          return cells.map((cell, i) =>
            cell
              ? [
                  cell.text,
                  ...marks(cell.from, lang),
                  cell.text === best ? "◆" : "",
                  i && cells[0] && !still ? moved(cell.size!, cells[0].size!, lang, "", "films") : "",
                  // the reports it rests on, each a link
                  ...[...new Set(cell.reports ?? cell.from.map(([end]) => end))].sort().map((end) => `/${lang}/week/${end}/`),
                ].join(" | ")
              : "–",
          );
        };
        const rows = [
          line((s) => printed(s.opened, "week_revenue", ["weeks_in_release"])),
          line((s) => printed(s.two, "week_revenue", ["weeks_in_release"])),
          line((s) => {
            if (s.hold === undefined) return null;
            const size = over(week(s.three!), week(s.two!));
            return {
              text: share(size),
              value: s.hold,
              size,
              from: [s.two!, s.three!].flatMap((row) => [at(row, "week_revenue"), at(row, "weeks_in_release")]),
            };
          }),
          line((s) => printed(s.best, "week_revenue")),
          line((s) => ({ text: share(s.peak), value: s.peak.value, size: s.peak, from: [at(s.peak.row, "week_revenue"), [s.peak.row.end, "revenue"]] })),
          line(({ run, price }) => ({
            text: String(Math.round(price)),
            value: price,
            size: over(sum(run.rows.map(week)), sum(run.rows.map((row) => fig(row.entry.week_tickets)))),
            from: run.rows.flatMap((row) => [at(row, "week_revenue"), at(row, "week_tickets")]),
            reports: [run.rows[0].end, run.last.end],
          })),
          line(
            (s) => ({
              text: say(`#${s.rank}`, `\u2066#${s.rank}\u2069`),
              value: s.rank,
              from: [],
              reports: s.run.rows.filter(({ entry }) => entry.rank === s.rank).map((row) => row.end),
            }),
            { low: true, still: true },
          ),
          line(
            (s) => {
              const cell = printed(s.run.last, "cum_revenue")!;
              return { ...cell, text: cell.text + (showing(s.run) ? "" : "+") };
            },
            { final: true, still: true },
          ),
          line(
            (s) => {
              const cell = printed(s.run.last, "cum_tickets")!;
              return { ...cell, text: cell.text + (showing(s.run) ? "" : "+") };
            },
            { final: true, still: true },
          ),
        ];
        expect(got.slice(0, 9), what).toEqual(rows);
        // weeks in the top 10: a floor may hide more of them, so only a way it cannot turn is told
        got[9].forEach((cell, i) => {
          const run = chosen[i],
            least = isFloor(run),
            [text] = cell.split(" | "),
            [judged] = chosen;
          expect(text, `${what}: ${name(run)}`).toBe(`${run.rows.length}${least ? "+" : ""}`);
          if (/up \|/.test(cell)) expect(ended && run.rows.length > judged.rows.length && !isFloor(judged), cell).toBe(true);
          if (/down \|/.test(cell)) expect(ended && run.rows.length < judged.rows.length && !least, cell).toBe(true);
        });
      }
    });

    test("the table of weeks and the chart hold every week the reports give", async ({ page }) => {
      for (const [what, chosen] of Object.entries(CASES))
        for (const [view, own, all] of [
          ["", "week_revenue", "cum_revenue"],
          ["&m=tix&k=wk", "week_tickets", "cum_tickets"],
        ] as const) {
          await compare(page, lang, `${query(chosen)}${view}`);
          const got = await see(page, (doc, { seen, fig, href, each }) => ({
            weeks: each(doc, "#weeks tbody tr", (tr) => [
              `${seen(tr.querySelector("th"))}${tr.getAttribute("aria-current") ? " <" : ""}`,
              ...each(tr, "td", (td) =>
                td.querySelector("a") ? [fig(td.querySelector(".value")), fig(td.querySelector("small")), href(td.querySelector("a"))] : seen(td),
              ),
            ]),
            doubts: doc.querySelectorAll("#chart .doubt").length,
            floor: Number(doc.querySelector("#chart .grid")!.getAttribute("d")!.split(" ").at(-1)),
            dots: each(doc, "#chart .at", (dot) => [dot.classList[0], Number(dot.getAttribute("cy"))] as const),
          }));
          const of = view ? own : all,
            read = shared(chosen);
          expect(got.weeks, `${what}${view}`).toEqual(
            Array.from({ length: Math.max(...chosen.map((run) => n(run.last))) }, (_, i) => [
              `${say("Week", "الأسبوع")} ${i + 1}${i + 1 === read ? " <" : ""}`,
              ...chosen.map((run) => {
                const row = weekOfRun(run, i + 1);
                if (!row) return "–";
                const rank = say(`#${row.entry.rank}`, `\u2066#${row.entry.rank}\u2069`),
                  small = `${amount(fig(row.entry[all]), all)} ${say("so far", "حتى الآن")} · ${rank} · ${day(row.end, lang, true)}`;
                return [marked(amount(fig(row.entry[own]), own), counted(row, own), lang), marked(small, counted(row, all), lang), `/${lang}/week/${row.end}/`];
              }),
            ]),
          );
          // on the chart a red dot stands on each figure in doubt, and the week read stands as high as its figure
          const red = (row: Row) => marks(counted(row, of), lang).some((mark) => mark.startsWith("red"));
          expect(got.doubts, what).toBe(chosen.flatMap((run) => run.rows).filter(red).length);
          const [[first, y] = ["", 0], ...rest] = got.dots,
            value = (cls: string) => weekOfRun(chosen[Number(cls.slice(1))], read)!.entry[of].value!;
          for (const [cls, other] of rest)
            expect((got.floor - other) / (got.floor - y), `${what}: ${cls} beside ${first}`).toBeCloseTo(value(cls) / value(first), 1);
        }
    });

    test("a reader picks a film, adds another, and reads any week of them", ALL, async ({ page }) => {
      const [a, b] = over_,
        search = page.locator("#picker input");
      await compare(page, lang, "");
      await expect(page.locator("#picker li button")).toHaveCount(30); // before a word is typed: ten of the latest, ten of the biggest and ten Saudi films
      await search.fill(a.film.title_latin!.toUpperCase());
      await search.press("Enter");
      await expect(page).toHaveURL(`/${lang}/compare/${query([a])}&w=${n(a.last)}`);
      const add = page.locator("#add"),
        dialog = page.getByRole("dialog");
      await expect(add).toBeFocused();
      await add.press("Enter");
      await expect(search).toBeFocused();
      await search.fill(b.film.title_ar ?? b.film.title_latin!);
      const found = dialog.getByRole("button", { name: name(b) }).first();
      await expect(found).toContainText(`${amount(fig(b.last.entry.cum_revenue), "cum_revenue")}+`); // it left the top 10, so that is a floor
      await found.click();
      await expect(dialog).toBeHidden();
      expect(await films(page)).toEqual([a.id, b.id]);
      let week = shared([a, b]);
      const at_ = async (to: number) => {
        week = to;
        await expect(page.locator("#week")).toHaveText(`${say("Week", "الأسبوع")} ${to}`);
        const verdict = sentence([a, b], to, "cum_revenue");
        expect(told((await see(page, (doc, { seen }) => seen(doc.querySelector("#sentence"))))!, verdict)).toBe(verdict.says);
        expect(new URL(page.url()).searchParams.get("w")).toBe(String(to));
      };
      await at_(week);
      await page.getByRole("button", { name: say("Earlier week", "أسبوع سابق") }).click();
      await at_(week - 1);
      await page.locator("#slider").focus();
      await page.keyboard.press(say("ArrowRight", "ArrowLeft")); // later is where the lines go
      await at_(week + 1);
      await page.keyboard.press("Home");
      await at_(1);
      await expect(page.getByRole("button", { name: say("Earlier week", "أسبوع سابق") })).toHaveAttribute("aria-disabled", "true");
      const chart = page.locator("#chart"),
        { width, height } = (await chart.boundingBox())!;
      await chart.click({ position: { x: say("end", "") ? width - 8 : 8, y: height / 2 }, force: true }); // the last week of the longer run
      await at_(Math.max(n(a.last), n(b.last)));
    });
  });

test("the judged film and the line-up change, and the keyboard is never lost", SAFARI, async ({ page }) => {
  const [a, b, c] = over_;
  await compare(page, "en", query([a, b, c]));
  const judge = page.getByRole("button", { name: `Make this the main film: ${title(c.film, "en")}`, exact: true });
  await judge.press("Enter");
  expect(await films(page)).toEqual([c.id, b.id, a.id]);
  await expect(page.locator("#films li").nth(2).locator("[data-judge]")).toBeFocused();
  await page.getByRole("button", { name: `Remove: ${title(b.film, "en")}`, exact: true }).click();
  expect(await films(page)).toEqual([c.id, a.id]);
  await expect(page.locator("#add")).toBeFocused();
  await page.locator("a[data-lang]").click();
  await expect(page).toHaveURL(/\/ar\/compare\//); // the other language opens the same comparison
  await expect.poll(() => films(page)).toEqual([c.id, a.id]);
  await page.locator("[data-remove]").first().click();
  await page.locator("[data-remove]").first().click();
  await expect(page.locator("#picker input")).toBeFocused();
  await expect(page).toHaveURL("/ar/compare/");
});

test("the picker marks a total in doubt", async ({ page }) => {
  const run = runs.find((run) => marks([at(run.last, "cum_revenue")], "en").some((mark) => mark.startsWith("red")));
  test.skip(!run, "no film's last total is in doubt");
  await compare(page, "en", "");
  await page.locator("#picker input").fill(title(run!.film, "en"));
  await expect(page.locator(`#picker button[value="${run!.id}"]`).getByRole("img", { name: /add up|price|verified/ })).toBeVisible();
});

test("five films at most, and none twice", async ({ page }) => {
  await compare(page, "en", query([...over_.slice(0, 6), over_[0]]));
  expect(await films(page)).toEqual(over_.slice(0, 5).map((run) => run.id));
  await expect(page.locator("#add")).toBeHidden();
});

test("every link shared before still opens its films", async ({ page }) => {
  const [a, b] = over_;
  await page.addInitScript(() => {
    Reflect.deleteProperty(URLSearchParams.prototype, "size");
  }); // Safari before 17 has none
  await compare(page, "en", `?f=${a.id}&vs=${b.id},no-such-film&m=tix&k=wk&w=2&a=old&c=1&z=9`);
  expect(await films(page)).toEqual([a.id, b.id]);
  await expect(page.locator("#week")).toHaveText("Week 2");
  await expect(page.locator("#comparison").getByRole("radio", { name: "Tickets" })).toBeChecked();
  await expect(page.locator("#comparison").getByRole("radio", { name: "That week" })).toBeChecked();
  for (const [old, list, checked] of [
    ["?board=1&sort=hold&country=SA", "?sort=hold&country=SA", 0],
    [`?f=${a.id}&vs=${b.id}&board=1`, query([a, b]), 2],
  ] as const) {
    await page.goto(`/en/compare/${old}`);
    await expect(page).toHaveURL(`/en/films/${list}`);
    await expect(page.locator("tbody input:checked")).toHaveCount(checked);
  }
});

test("Share copies the address, or shows it where nothing can be copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    Reflect.deleteProperty(Navigator.prototype, "share");
  });
  await compare(page, "en", query(over_.slice(0, 2)));
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.locator("#shared")).toHaveText("Link copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("not allowed"));
  });
  await page.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.locator("#shared")).toHaveText(page.url());
});

test.describe("when it cannot work", () => {
  test("a comparison that does not load says so", async ({ browser, baseURL }) => {
    const page = await (await browser.newContext({ baseURL })).newPage(); // apart: the page rightly logs the failure
    await page.route("**/data/bench.json", (route) => route.fulfill({ status: 503 }));
    await page.goto("/en/compare/");
    await expect(page.getByRole("status").first()).toHaveText("The comparison could not load. Reload the page.");
    await page.context().close();
  });
  test("with scripts off it leads to the films", async ({ browser, baseURL }) => {
    const page = await (await browser.newContext({ baseURL, javaScriptEnabled: false })).newPage();
    await page.goto("/en/compare/");
    await expect(page.locator("noscript p")).toBeVisible();
    await expect(page.locator("noscript li a")).toHaveText(latest.entries.map((e) => title(runs.find((run) => run.id === e.run_id)!.film, "en")));
    await expect(page.locator("main :is(input, button):visible")).toHaveCount(0);
    await page.context().close();
  });
});

test("the comparison stays whole at any week, with any films", async ({ page }) => {
  for (const [lang, size] of [
    ["ar", PHONE],
    ["en", DESKTOP],
  ] as const) {
    await page.setViewportSize(size);
    for (const chosen of Object.values(CASES)) {
      await compare(page, lang, query(chosen));
      for (const week of [1, Math.max(...chosen.map((run) => n(run.last)))]) {
        await page.locator("#slider").fill(String(week));
        expect.soft(await faultsOf(page), `${query(chosen)} in ${lang}, week ${week}`).toEqual([]);
      }
    }
  }
});
