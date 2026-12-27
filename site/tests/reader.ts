// The reader every test is: one who has been here before (no tour), with no poster loaded, on pages that must raise no error.
import { test as base, type Page } from "@playwright/test";

export { expect, type Locator, type Page } from "@playwright/test";
export const PHONE = { width: 390, height: 844 },
  SMALL = { width: 320, height: 640 },
  DESKTOP = { width: 1280, height: 900 };
/** Engines beside Chromium that run a test: the ones that once differed on it, or can. */
export const ALL = { tag: ["@webkit", "@firefox"] },
  SAFARI = { tag: "@webkit" },
  FIREFOX = { tag: "@firefox" };
export const NEW_READER = { cookies: [], origins: [] };

export const test = base.extend<{ sound: void }>({
  storageState: async ({ baseURL }, use) => {
    await use({ cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: "sbo-tour", value: "seen" }] }] });
  },
  context: async ({ context }, use) => {
    await context.route("**/posters/**", (route) => route.abort());
    await context.route("**/image.tmdb.org/**", (route) => route.abort());
    await use(context);
  },
  /** No page of any test may throw, log an error or break the Content-Security-Policy. */
  sound: [
    async ({ context }, use) => {
      const errors: string[] = [];
      context.on("weberror", (e) => {
        if (!/ResizeObserver loop/.test(e.error().message)) errors.push(`${e.page()?.url()}: ${e.error().message}`); // a drawing put off to the next frame, not a fault
      });
      context.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource|ERR_FAILED|downloadable font/.test(m.text())) errors.push(`${m.page()?.url()}: ${m.text()}`);
      });
      await use();
      base.expect(errors, "errors the pages raised").toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens a page and waits for its type, so that what is measured is what is read. */
export async function open(page: Page, path: string) {
  await page.goto(path);
  await page.evaluate(() => document.fonts.ready.then(() => null));
}
/** How far the page can be pushed sideways, in px. */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
