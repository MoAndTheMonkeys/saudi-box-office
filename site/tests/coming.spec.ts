// Coming soon: what the cinemas announced, under the week it opens, and gone from the page once it has.
import type { Coming } from "../src/lib/coming";
import { ALL, expect, open, test } from "./reader";
import { LANGS, upcoming } from "./truth";

const opens = (film: Coming) => Object.values(film.dates).sort()[0];
const before = new Date(`${upcoming[0] ? opens(upcoming[0]) : "2026-01-01"}T00:00:00+03:00`).getTime() - 36e5;

for (const lang of LANGS)
  test(`${lang} › every announced film is there once, the soonest first, and home leads to them`, async ({ page }) => {
    await page.clock.setFixedTime(before);
    await open(page, `/${lang}/coming/`);
    await expect(page.locator(".film:visible")).toHaveCount(upcoming.length);
    const dates = await page.locator(".film").evaluateAll((films) => films.map((film) => (film as HTMLElement).dataset.opens));
    expect(dates).toEqual(upcoming.map(opens));
    await open(page, `/${lang}/`);
    await page.locator("section:has(#coming) a.link").first().click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/coming/$`));
  });

test("a film leaves the page on the day it opens, and its week with its last film", ALL, async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${opens(upcoming.at(-1)!)}T09:00:00+03:00`));
  await open(page, "/en/coming/");
  await expect(page.locator(".film:visible")).toHaveCount(0);
  await expect(page.locator("main section:visible")).toHaveCount(0);
});
