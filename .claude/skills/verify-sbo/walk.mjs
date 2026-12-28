// The site as a reader walks it: every kind of page reached by its links, in both languages, then each state of a page
// that data/ holds. It proves that the pages open, lead to each other and log no error; what a page has to say is
// proved in site/tests/ (MAP.md names the file).
import fs from "node:fs";
import path from "node:path";
import { settledIn } from "../../../site/src/lib/decided.ts";

/** An address for every state worth a look, by name. Null for one that the reports do not hold today. */
export function states(root) {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, "data", file), "utf8"));
  const reports = fs.readdirSync(path.join(root, "data/reports")).sort().map((file) => read(`reports/${file}`)).filter((r) => r.state === "published");
  const films = read("films.json"), held = new Map(reports.map((r) => [r.end_date, r])), latest = reports.at(-1).end_date;
  const open = read("review.json").open.filter((check) => held.has(check.report));
  const after = (end) => new Date(Date.parse(end) + 7 * 864e5).toISOString().slice(0, 10);
  const none = read("weeks.json").filter((w) => !w.report && w.end_date < latest).map((w) => w.end_date);
  const rows = reports.flatMap((r) => r.entries.map((entry) => ({ end: r.end_date, ...entry })));
  const runs = Object.values(Object.groupBy(rows, (row) => row.run_id)), counter = (row) => row.weeks_in_release.value;
  const longest = (title) => Object.values(films).filter((f) => f[title]).reduce((a, b) => (b[title].length > a[title].length ? b : a)).id;

  const week = (end) => end && `/en/week/${end}/`, film = (id) => id && `/en/film/${id}/`, filmOf = (run) => film(run?.[0].film_id);
  /** The film of the row that a check or a decision is on. */
  const filmAt = (end, at) => film(at && held.get(end).entries.find((e) => String(e.rank) === at.split("/")[1])?.film_id);
  const doubt = open.find((check) => check.path.startsWith("entries/")), printed = rows.find((row) => Object.values(row).some((field) => / Printed: [^:]+$/.test(field?.note ?? "")));
  const settled = reports.map((r) => [r.end_date, [...settledIn(r).keys()].find((at) => at.startsWith("entries/"))]).find(([, at]) => at);
  const left = runs.filter((run) => run.at(-1).end !== latest), showing = runs.filter((run) => run.at(-1).end === latest).map((run) => run[0].run_id);
  return {
    "week: the first report": week(reports[0].end_date),
    "week: no report": week(none.at(-1)),
    "week: the week before has no report": week(none.map(after).find((end) => held.has(end))),
    "week: a red mark": week(open.at(-1)?.report),
    "film: a red mark": filmAt(doubt?.report, doubt?.path),
    "film: an amber mark (a misprint)": film(printed?.film_id),
    "film: a grey ring (a settled value)": filmAt(...(settled ?? [])),
    "film: shown again (two runs)": film(Object.values(films).find((f) => f.runs.length > 1)?.id),
    "film: running before the first report": filmOf(runs.find((run) => run[0].end === reports[0].end_date && counter(run[0]) > 1)),
    "film: one week only": filmOf(left.find((run) => run.length === 1)),
    "film: the longest run": filmOf(runs.reduce((a, b) => (b.length > a.length ? b : a))),
    "film: weeks without a report inside its run": filmOf(runs.find((run) => none.some((end) => end > run[0].end && end < run.at(-1).end))),
    "film: printed under two countries": film(Object.values(films).find((f) => f.countries.length > 1)?.id),
    "film: no age rating": filmOf(runs.find((run) => run.every((row) => !row.rating.value))),
    "film: the longest English title": film(longest("title_latin")),
    "film: the longest Arabic title": film(longest("title_ar"))?.replace("/en/", "/ar/"),
    "compare: five films, one still showing": `/en/compare/?f=${showing[0]}&vs=${left.sort((a, b) => b.length - a.length).slice(0, 4).map((run) => run[0].run_id).join(",")}`,
    "compare: tickets, week by week, week 2": `/ar/compare/?f=${showing[0]}&vs=${showing[1]}&m=tix&k=wk&w=2`,
    "films: an old link to the board": `/en/compare/?board=1&f=${showing[0]}&sort=hold&country=SA`,
  };
}

export default async function walk({ base, root, open, snap, absent, expect }) {
  /** The page is there, whole, in its language and no wider than the screen. */
  async function arrive(page, lang, address, label) {
    await expect(page).toHaveURL(address instanceof RegExp ? address : base + address);
    await expect(page.locator("html")).toHaveAttribute("dir", lang === "ar" ? "rtl" : "ltr");
    await expect(page.locator("main h1").first()).toBeAttached();
    const { scrollWidth, clientWidth } = await page.locator("html").evaluate(({ scrollWidth, clientWidth }) => ({ scrollWidth, clientWidth }));
    expect(scrollWidth, `${page.url()} scrolls sideways`).toBeLessThanOrEqual(clientWidth);
    await snap(page, label);
  }
  for (const [lang, locale, other] of [["ar", "ar-SA", "en"], ["en", "en-GB", "ar"]]) {
    const page = await open({ locale, storageState: { cookies: [], origins: [] } }), tour = page.locator("#tour");
    const link = (address) => page.locator(`a[href="${address}"]:visible`).first();
    const see = async (section, label = section) => { await page.locator(`nav a[href="/${lang}/${section}/"]`).click(); await arrive(page, lang, `/${lang}/${section}/`, `${lang}-${label}`); };

    // the bare address, the tour of a first visit, this week
    await page.goto(base);
    await expect(tour).toBeVisible();
    await arrive(page, lang, `/${lang}/`, `${lang}-tour`);
    for (let step = 1; step <= 8; step++) {
      await expect(tour.locator("[data-at]")).toHaveText(String(step));
      await tour.locator("[data-next]").click();
    }
    await expect(tour).toBeHidden();
    await expect(page.locator("#films li")).toHaveCount(2);
    await page.goto(`${base}/${lang}/`);
    await snap(page, `${lang}-home`);

    // an older week by its bar, a film of its top 10, a comparison of it with a film from the picker
    await page.locator("[data-skyline] a:not([aria-current])").nth(1).click();
    await arrive(page, lang, /\/week\/[\d-]+\/$/, `${lang}-week`);
    await page.locator('.top [value="week_tickets"]').check();
    await page.locator('[data-by="week_tickets"]:visible a.open').first().click();
    await arrive(page, lang, /\/film\/[\w-]+\/$/, `${lang}-film`);
    await link(await page.locator('main a[href*="/compare/?f="]').getAttribute("href")).click();
    await expect(page.locator("#films li")).toHaveCount(1);
    await page.locator("#add").click();
    await snap(page, `${lang}-picker`);
    await page.locator("[data-found] button:enabled").first().click();
    await expect(page.locator("#films li")).toHaveCount(2);
    await arrive(page, lang, /\?f=[^&]+&vs=[^&]+&w=\d+$/, `${lang}-compare`);

    // the lists: searched, sorted, two films ticked and compared
    await see("films");
    await page.locator("[name=find]").fill("spider");
    await expect(page.locator("tbody tr:visible").first()).toHaveAttribute("data-find", /spider/);
    await page.locator("[type=reset]").click();
    await page.locator("[name=sort]").selectOption("hold");
    for (const row of [0, 1]) await page.locator("tbody tr:visible .pick label").nth(row).click();
    await arrive(page, lang, /\/films\/\?f=[^&]+&vs=[^&]+&sort=hold$/, `${lang}-films-ticked`);
    await page.locator(".tray a").click();
    await expect(page.locator("#films li")).toHaveCount(2);
    await see("saudi-films");
    await see("trends");

    // a word's answer from the footer's FAQ, the tour again, and the same page in the other language
    await page.locator(`footer a[href="/${lang}/faq/"]`).click();
    await arrive(page, lang, `/${lang}/faq/`, `${lang}-faq`);
    await page.locator("[data-replay]").click();
    await expect(tour).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tour).toBeHidden();
    await page.goto(`${base}/${lang}/faq/`);
    await page.locator("[data-lang]").click();
    await arrive(page, other, `/${other}/faq/`, `${lang}-to-${other}`);
    await page.goto(base);
    await expect(page).toHaveURL(`${base}/${other}/`); // the choice is remembered over the browser's language
  }

  const page = await open();
  for (const [name, address] of Object.entries(states(root))) {
    if (!address) { console.log(`note: ${name}: none today`); continue; }
    await page.goto(base + address);
    if (address.includes("/compare/?f=")) await expect(page.locator("#films li")).toHaveCount(address.split(/,|&vs=/).length);
    await arrive(page, address.slice(1, 3), name.startsWith("films") ? /\/en\/films\/\?f=[^&]+&sort=hold&country=SA$/ : address.includes("?") ? /&w=\d+$/ : address, name.replace(/\W+/g, "-"));
  }
  absent("/en/nowhere/");
  await page.goto(`${base}/en/nowhere/`);
  await page.locator('a[href="/en/"]').click();
  await arrive(page, "en", "/en/", "back-from-404");
}
