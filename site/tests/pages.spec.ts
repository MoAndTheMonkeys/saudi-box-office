// What holds for every page there is, in both languages and on every screen.
import AxeBuilder from "@axe-core/playwright";
import { addDays } from "../src/lib/fmt";
import { read } from "./documents";
import { eachOf, faultsOf, missed } from "./layout";
import { ALL, expect, open, test, type Page } from "./reader";
import { countryOf, first, highest, LANGS, newest, reports, runs, silent, title, valuesMarked, type Run } from "./truth";

const film = (run: Run | undefined) => (run ? [`film/${run.film.id}/`] : []),
  week = (end: string | undefined) => (end ? [`week/${end}/`] : []);
const word = (run: Run) =>
  Math.max(
    ...LANGS.flatMap((lang) =>
      title(run.film, lang)
        .split(" ")
        .map((w) => w.length),
    ),
  );
const biggest = newest.toSorted((a, b) => b.last.entry.cum_revenue.value! - a.last.entry.cum_revenue.value!);
/** Compare with nothing chosen, with one film, and with five: the longest names there are among them. */
const wordy = newest.toSorted((a, b) => title(b.film, "en").length - title(a.film, "en").length).slice(0, 2);
const five = `compare/?f=${wordy[0].id}&vs=${[wordy[1], ...biggest.slice(0, 3)].map((run) => run.id).join(",")}`;
/** One page of each kind and, of the pages made from reports, one in each state the data holds. */
const PAGES = [
  ...new Set([
    "",
    "compare/",
    `compare/?f=${biggest[0].id}`,
    five,
    "films/",
    "saudi-films/",
    "coming/",
    "trends/",
    "faq/",
    ...week(first.end_date),
    ...week(silent[0]),
    ...week(reports.find((r) => silent.includes(addDays(r.end_date, -7)))?.end_date),
    ...(["red", "amber", "grey"] as const).flatMap((tone) =>
      valuesMarked(tone)
        .slice(0, 1)
        .flatMap(([end]) => week(end)),
    ),
    ...film(highest(runs, (run) => run.rows.length)),
    ...film(highest(runs, word)),
    ...film(runs.find((run) => run.rows.length === 1)),
    ...film(runs.find((run) => run.rows[0].end === first.end_date && run.rows[0].entry.weeks_in_release.value! > 4)),
    ...film(runs.find((run) => !countryOf(run.film))),
    ...film(runs.find((run) => run.rows.every(({ entry }) => !entry.rating.value))),
  ]),
];

test.use({ hasTouch: true });
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map(
    ({ id, nodes }) =>
      `${id}: ${nodes
        .map((node) => node.target.join(" "))
        .slice(0, 3)
        .join(", ")}`,
  );
}
/** A screen reader names a figure by its column's heading: each row has a cell under every one. */
const headless = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("table")]
      .filter((table) => {
        const wide = (row: HTMLTableRowElement) => [...row.cells].reduce((sum, cell) => sum + cell.colSpan, 0),
          [head, ...rows] = table.rows;
        return !head.querySelector("th") || rows.some((row) => wide(row) !== wide(head) && !row.querySelector(".phone"));
      })
      .map((table) => table.outerHTML.slice(0, 80)),
  );
for (const path of [...LANGS.flatMap((lang) => PAGES.map((page) => `/${lang}/${page}`)), "/404.html"])
  test(`${path} is whole, readable and accessible`, ALL, async ({ page, browserName }) => {
    await open(page, path);
    if (path.includes("compare")) await expect(page.locator("#waiting")).toHaveCount(0);
    await expect(page.locator("h1")).toHaveCount(1);
    const lang = path.startsWith("/en") ? "en" : "ar";
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    expect(await headless(page), "tables whose rows have more or fewer cells than headings").toEqual([]);
    for (const width of [1440, 1280, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      expect.soft(await faultsOf(page), `at ${width}`).toEqual([]);
      if (browserName === "chromium" && [1280, 390].includes(width)) expect.soft(await accessible(page), `axe at ${width}`).toEqual([]);
    }
    expect(await missed(page), "controls that lie on one another, for a finger").toEqual([]);
  });

for (const lang of LANGS)
  for (const [kind, paths] of [
    ["week", reports.map((r) => `week/${r.end_date}/`)],
    ["film", newest.map((run) => `film/${run.film.id}/`)],
  ] as const)
    test(`every ${kind} page is whole on every screen, in ${lang}`, async ({ page }) => {
      test.setTimeout(120_000);
      await open(page, `/${lang}/${paths[0]}`);
      const found: string[] = [];
      await eachOf(
        page,
        paths.map((path) => `/${lang}/${path}`),
        async (path) => {
          // any total may come to be in doubt one day: each has a mark beside it here
          await page.evaluate(() => {
            for (const total of document.querySelectorAll(".hero .big:not(:has(.mark))"))
              total.insertAdjacentHTML("beforeend", '<button class="mark red"></button>');
          });
          for (const width of [1280, 768, 390, 320]) {
            await page.setViewportSize({ width, height: 844 });
            found.push(...(await faultsOf(page)).map((fault) => `${path} at ${width}: ${fault}`));
          }
        },
      );
      expect(found).toEqual([]);
    });

test("Arabic is the mirror of English: every row and every drawing", async ({ page }) => {
  /** Where the first and the last of each row's parts stand, by the row's place on the page; and every drawing's points, from its reading start. */
  const rows = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("body :is(tr, ol, ul, dl, nav, header, footer, form, .title, .film, .head, .market, .sum)")].flatMap((el, i) => {
        const [a, b] = [...el.children]
          .filter((x) => x.checkVisibility() && x.getBoundingClientRect().width > 2)
          .map((x) => x.getBoundingClientRect())
          .filter((x, _, all) => x.top < all[0].bottom && x.bottom > all[0].top)
          .reduce<DOMRect[]>((ends, x) => [ends[0] ?? x, x], []);
        return a && b && Math.abs(a.left - b.left) > 4 ? [[`${i} ${el.tagName} ${el.className}`, Math.sign(b.left - a.left)] as const] : [];
      }),
    );
  for (const width of [1280, 390])
    for (const path of ["", ...film(highest(runs, (run) => run.rows.length)), "films/", "saudi-films/", "trends/", "faq/"]) {
      await page.setViewportSize({ width, height: 900 });
      await open(page, `/en/${path}`);
      const english = await rows();
      await open(page, `/ar/${path}`);
      const arabic = new Map(await rows()),
        both = english.filter(([row]) => arabic.has(row));
      expect(both.length, path).toBeGreaterThan(3);
      expect(
        both.filter(([row, way]) => arabic.get(row) === way).map(([row]) => row),
        `${path} at ${width}: rows that run the same way`,
      ).toEqual([]);
    }
  const paths = ["", "trends/", "faq/", ...week(first.end_date)],
    [english, arabic] = await Promise.all(
      LANGS.map((lang) =>
        read(
          page,
          paths.map((path) => `/${lang}/${path}`),
          (doc) =>
            [...doc.querySelectorAll("svg:is(.chart, .spark)")].map((svg) => {
              const width = +svg.getAttribute("viewBox")!.split(" ")[2],
                num = (el: Element, name: string) => +(el.getAttribute(name) ?? 0);
              return {
                width,
                at: [...svg.querySelectorAll("path, rect, circle, text")].map((el) =>
                  el.tagName === "path"
                    ? Number(/M([\d.]+)/.exec(el.getAttribute("d")!)![1])
                    : el.tagName === "circle"
                      ? num(el, "cx")
                      : num(el, "x") + num(el, "width") / 2,
                ),
              };
            }),
        ),
      ),
    );
  for (const [i, path] of paths.entries()) {
    expect(english[i].length, path).toBeGreaterThan(0);
    for (const [n, { width, at }] of english[i].entries())
      at.forEach((x, k) => expect(arabic[i][n].at[k], `${path}, drawing ${n + 1}, shape ${k + 1}`).toBeCloseTo(width - x, 0));
  }
});
