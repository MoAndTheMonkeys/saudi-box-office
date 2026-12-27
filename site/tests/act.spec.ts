// What the pages tell the worker about a reader's actions, and what they do not.
import { expect, open, test, type Page } from "./reader";

/** Every report the page sends, as [name, detail]. */
async function told(page: Page) {
  const sent: [string, string][] = [];
  await page.route("**/act", async (route) => {
    const { name, detail } = JSON.parse(route.request().postData()!) as { name: string; detail: string };
    sent.push([name, detail]);
    await route.fulfill({ status: 204 });
  });
  return sent;
}

test("a sort, a filter and a film added to Compare are each told once, and typed words never", async ({ page }) => {
  const sent = await told(page);
  await open(page, "/en/films/");
  await page.locator("select[name=sort]").selectOption("tickets");
  await page.locator("input[name=find]").fill("private words");
  await page.locator("select[name=year]").selectOption("2025");
  await expect.poll(() => sent).toEqual([["sort", "tickets"], ["filter", "year 2025"]]);
  await open(page, "/ar/compare/");
  await page.locator("#picker button[value]").first().click();
  await expect.poll(() => sent.at(-1)?.[0]).toBe("compare");
});

test("a reader whose browser asks not to be counted is not", async ({ page }) => {
  const sent = await told(page);
  await page.addInitScript(() => Object.defineProperty(navigator, "globalPrivacyControl", { value: true }));
  await open(page, "/en/films/");
  await page.locator("select[name=sort]").selectOption("tickets");
  await expect(page).toHaveURL(/sort=tickets/);
  expect(sent).toEqual([]);
});
