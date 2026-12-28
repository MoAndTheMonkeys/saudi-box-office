// The release calendar: every film the cinemas dated, under the box office week it opens in, beside what the same week
// of the year before made.
import { addDays } from "../src/lib/fmt";
import type { Coming } from "../src/lib/coming";
import { read } from "./documents";
import { ALL, expect, open, test } from "./reader";
import { figure, highest, LANGS, listed, reportOf, upcoming } from "./truth";

const opens = (film: Coming) => Object.values(film.dates).sort()[0];
/** The Saturday a box office week ends on. */
const saturday = (iso: string) => addDays(iso, 6 - new Date(`${iso}T00:00:00Z`).getUTCDay());
/** The calendar opens on the running week while a film is still to open in it, or its Thursday is still to come: the
 *  lists drop a film on the day it opens. */
const start = saturday(upcoming.some((film) => saturday(opens(film)) === saturday(listed)) ? listed : addDays(listed, 3)),
  ahead = upcoming.filter((film) => saturday(opens(film)) >= start);

for (const lang of LANGS)
  test(`${lang} › every announced film stands once, in the week it opens, beside that week a year before`, async ({ page }) => {
    const [got] = await read(page, [`/${lang}/coming/`], (doc, { seen, fig, each }) => ({
      weeks: each(doc, ".weeks > li", (li) => ({
        end: li.getAttribute("data-ends")!,
        films: each(li, ".film", (film) => [seen(film.querySelector("bdi")), film.getAttribute("data-opens")!]),
        before: fig(li.querySelector(".was .fig")),
        busy: li.classList.contains("busy"),
      })),
      later: seen([...doc.querySelectorAll("p.note")].find((p) => p.querySelector("bdi"))),
    }));
    const name = (film: Coming) => (lang === "ar" && film.arabic && film.title_ar) || film.title_latin,
      ends = got.weeks.map(({ end }) => end),
      on = (end: string) => ahead.filter((film) => saturday(opens(film)) === end);
    if (!ahead.length) return expect(got.weeks).toEqual([]);
    expect(ends[0]).toBe(start);
    // week after week, the empty ones too
    expect(ends).toEqual(ends.map((_, i) => addDays(ends[0], 7 * i)));
    const most = Math.max(...ends.map((end) => on(end).length));
    for (const { end, ...week } of got.weeks) {
      const before = addDays(end, -364);
      expect(week, end).toEqual({
        films: on(end).map((film) => [name(film), opens(film)]),
        before: reportOf.has(before) ? figure([before, "revenue"], lang) : null,
        busy: on(end).length === most && most > 0,
      });
    }
    const further = ahead.filter((film) => saturday(opens(film)) > ends.at(-1)!);
    for (const film of further) {
      expect(got.later).toContain(name(film));
    }
    expect(got.weeks.flatMap(({ films }) => films).length + further.length).toBe(ahead.length);
  });

test("the menu leads to the calendar, and its busiest week is named at the top", ALL, async ({ page }) => {
  await open(page, "/en/");
  await page.locator(".nav").getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL("/en/coming/");
  if (!ahead.length) return expect(page.locator("main")).toContainText("No film has a date");
  const busiest = highest(await page.locator(".weeks > li").all().then((all) => Promise.all(all.map(async (li) => ({ n: await li.locator(".film").count(), name: await li.locator("h2").innerText() })))), ({ n }) => n);
  await expect(page.locator(".facts")).toContainText(busiest.name);
});
