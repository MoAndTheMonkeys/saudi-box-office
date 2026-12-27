// A film's page: its total, the figures that place it, and every week of each run.
import { addDays, count, countryName, day, pct, sar, weekRange } from "../src/lib/fmt";
import { read } from "./documents";
import { expect, open, PHONE, test } from "./reader";
import {
  at,
  countryOf,
  figure,
  first,
  highest,
  isFloor,
  LANGS,
  latest,
  marks,
  moved,
  reportOf,
  revenue,
  runs,
  runsOf,
  shape,
  sourceOf,
  title,
  type Row,
  type Run,
} from "./truth";

const shapes = new Map(runs.map((run) => [run, shape(run)]));
const longest = highest(runs, (run) => run.rows.length);

for (const lang of LANGS)
  test.describe(lang, () => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en),
      week = (end: string) => `/${lang}/week/${end}/`;

    test("the page of every film prints its runs as the reports do", async ({ page }) => {
      const films = [...runsOf.values()];
      const pages = await read(
        page,
        films.map(([{ film }]) => `/${lang}/film/${film.id}/`),
        (doc, { seen, fig, change, href, style, each }) => ({
          name: seen(doc.querySelector("h1")),
          about: each(doc, "header > p", (p) => seen(p)!.replaceAll(" ", "")),
          compare: href(doc.querySelector("header .btn")),
          described: doc.querySelector("meta[name=description]")!.getAttribute("content"),
          runs: each(doc, "article", (run) => ({
            total: fig(run.querySelector(".hero .big")),
            under: each(run, ".hero p > *", seen),
            links: each(run, ".hero p a", href),
            facts: each(run, "dl > div", (div) => [seen(div.querySelector("dt")), fig(div.querySelector("dd > .fig")), seen(div.querySelector("dd + dd"))]),
            columns: each(run, ".col", (col) => [seen(col.querySelector("b")), style(col.querySelector("i"), "--v"), !!col.querySelector(".none")]),
            weeks: each(run, "tbody tr", (tr) =>
              tr.classList.contains("out")
                ? { out: seen(tr), span: +style(tr, "--span")! }
                : {
                    week: [seen(tr.querySelector(".open")), seen(tr.querySelector("th small"))].join(" "),
                    doubts: [...new Set(each(tr, "th", fig))].map((text) => text!.split(" | ").slice(1)).flat(),
                    to: href(tr.querySelector(".open")),
                    rank: seen(tr.querySelector(".rank")),
                    revenue: fig(tr.querySelector(".rev .fig")),
                    change: change(tr.querySelector(".chg .dlt")),
                    tickets: fig(tr.querySelector(".tix .fig")),
                    total: fig(tr.querySelector(".sum .fig")),
                    source: href(tr.querySelector(".src a")) ?? tr.querySelector(".src small")!.getAttribute("title"),
                  },
            ),
          })),
        }),
      );
      for (const [i, own] of films.entries()) {
        const { film, id, last, rows } = own.at(-1)!,
          name = title(film, lang),
          other = title(film, lang === "ar" ? "en" : "ar"),
          rating = rows.findLast(({ entry }) => entry.rating.value)?.entry.rating.value;
        const from = [...new Set(own.flatMap((run) => run.rows).flatMap(({ entry }) => entry.country.value ?? []))].sort();
        const about = [
          `${other === name ? "" : `${other} · `}${from.map((code) => countryName(code, lang)).join("")}${rating ? `· ${rating}` : ""}`,
          last.end === latest.end_date
            ? say(`#${last.entry.rank} this week`, `المركز ${last.entry.rank} هذا الأسبوع`)
            : `${say("Last in the top 10:", "آخر ظهور في أعلى 10:")} ${weekRange(last.end, lang)}`,
          ...(own.length > 1 ? [say("A separate run. Its totals may include the earlier run.", "فترة عرض مستقلة. قد يتضمن إجماليها فترة العرض السابقة.")] : []),
        ];
        expect(pages[i], film.id).toEqual({
          name,
          about: about.map((words) => words.replaceAll(" ", "")),
          compare: `/${lang}/compare/?f=${encodeURIComponent(id)}`,
          described: expect.stringContaining(sar(last.entry.cum_revenue.value!, lang, last.entry.cum_revenue.precision)),
          runs: own.toReversed().map(printed),
        });
      }
    });
    /** "Top 5%": where a figure stands among those of every run, said in the upper half only. */
    function place(kind: "total" | "w2" | "hold" | "weeks", mine: number | undefined) {
      const others = [...shapes.values()].flatMap((s) => s[kind] ?? []),
        above = mine === undefined ? 1 : others.filter((v) => v > mine).length / others.length;
      return above > 0.5 ? "" : `${say("Top", "أعلى")} ${pct(Math.max(1, Math.round(100 * above)), lang)} `;
    }
    const n = (row: Row) => row.entry.weeks_in_release.value!;
    /** A run as its film's page prints it. */
    function printed(run: Run) {
      const { film, rows, last } = run,
        s = shapes.get(run)!,
        saudi = countryOf(film) === "SA",
        least = isFloor(run),
        known = [at(last, "cum_revenue"), at(last, "cum_tickets")] as const;
      const [lead, leadName] = s.two
        ? [s.two, say("First full week", "أول أسبوع كامل")]
        : s.opened
          ? [s.opened, say("Opening week", "أسبوع الافتتاح")]
          : [s.best, say("Best week", "أفضل أسبوع")];
      const held = [s.two, s.three].flatMap((row) => (row ? marks([at(row, "week_revenue"), at(row, "weeks_in_release")], lang) : []));
      const columns = Array.from({ length: (Date.parse(last.end) - Date.parse(rows[0].end)) / 604_800_000 + n(rows[0]) }, (_, i) =>
        addDays(rows[0].end, 7 * (i + 1 - n(rows[0]))),
      );
      return {
        total: figure(known[0], lang, true),
        under: [
          place("total", s.total).trim(),
          `${say("through", "حتى")} ${day(last.end, lang, true)}`,
          saudi && say("The Commission's yearly reports", "تقارير الهيئة السنوية"),
        ].filter(Boolean),
        links: [
          ...(place("total", s.total) ? [`/${lang}/faq/#top-pct`] : []),
          week(last.end),
          ...(saudi ? [`https://film.moc.gov.sa/${say("en/", "")}Publications`] : []),
        ],
        facts: [
          [leadName, figure(at(lead, "week_revenue"), lang), place("w2", s.w2) + say(`week ${n(lead)}`, `الأسبوع ${n(lead)}`)],
          ...(s.hold === undefined
            ? []
            : [
                [
                  say("Hold", "الصمود"),
                  [pct(Math.round(100 * s.hold), lang), ...held].join(" | "),
                  place("hold", s.hold) + say("week 3 ÷ week 2", "الأسبوع 3 ÷ 2"),
                ],
              ]),
          [say("Best rank", "أفضل مركز"), `#${s.rank}`, count(rows.filter(({ entry }) => entry.rank === s.rank).length, "week", lang)],
          [
            say("Weeks in top 10", "أسابيع في أعلى 10"),
            `${s.weeks}${least ? "+" : ""}`,
            (place("weeks", s.weeks) + (least ? say("at least", "على الأقل") : "")).trim(),
          ],
          [say("Tickets so far", "التذاكر حتى الآن"), figure(known[1], lang), null],
        ],
        columns: columns.map((end) => {
          const row = rows.find((one) => one.end === end);
          return row ? [String(row.entry.rank), `${((100 * revenue(row)) / revenue(s.best)).toFixed(1)}%`, false] : [null, null, !reportOf.has(end)];
        }),
        weeks: lines(run, columns),
      };
    }
    /** Why a week of a run has no figures. */
    const away = (end: string) =>
      reportOf.has(end)
        ? say("not in the top 10", "خارج أعلى 10")
        : end < first.end_date
          ? say("before the first report", "قبل أول تقرير")
          : say("no report on the Commission's pages", "لا يوجد تقرير في صفحات الهيئة");
    /** The rows of a run's table: a week each, and one for each stretch of weeks the film is missing from for one reason. */
    function lines({ rows }: Run, ends: string[]) {
      const found = new Map(rows.map((row) => [row.end, row])),
        stretches: string[][] = [];
      for (const end of ends) {
        const before = stretches.at(-1)?.at(-1);
        if (before && !found.has(end) && !found.has(before) && away(end) === away(before)) stretches.at(-1)!.push(end);
        else stretches.push([end]);
      }
      return stretches.map((stretch) => {
        const [end] = stretch,
          row = found.get(end),
          before = found.get(addDays(end, -7)),
          to = stretch.at(-1)!,
          from = addDays(end, -6);
        if (!row) {
          const days = stretch.length === 1 ? weekRange(end, lang) : `${day(from, lang, from.slice(0, 4) !== to.slice(0, 4))} – ${day(to, lang, true)}`;
          return { out: `${days}: ${away(end)}`, span: stretch.length };
        }
        const { entry, report } = row,
          whole: [string, string] = [end, `entries/${entry.rank}`];
        return {
          week: `${say("Week", "الأسبوع")} ${n(row)} ${weekRange(end, lang)}`,
          doubts: marks([whole, at(row, "title"), at(row, "weeks_in_release"), at(row, "country"), at(row, "rating")], lang),
          to: week(end),
          rank: `#${entry.rank}`,
          revenue: figure(at(row, "week_revenue"), lang),
          change: before ? moved(entry.week_revenue, before.entry.week_revenue, lang) : null,
          tickets: figure(at(row, "week_tickets"), lang),
          total: figure(at(row, "cum_revenue"), lang),
          source: sourceOf(report, entry.week_revenue) ?? say("Original currently unavailable", "الأصل غير متاح حاليًا"),
        };
      });
    }
  });

test("a week of a run leads to that week's page, on a phone too", async ({ page }) => {
  const { film, rows } = longest;
  for (const size of [null, PHONE]) {
    if (size) await page.setViewportSize(size);
    await open(page, `/en/film/${film.id}/`);
    await page.locator(`tr[data-end="${rows[1].end}"] .tix`).click({ force: true }); // the row's link lies over it
    await expect(page).toHaveURL(`/en/week/${rows[1].end}/`);
  }
});
