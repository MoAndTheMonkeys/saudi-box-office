// What a reader does anywhere on the site: a first visit, a mark's reason, the two languages, the FAQ, a poor connection, paper.
import { faultsOf } from "./layout";
import { ALL, DESKTOP, expect, FIREFOX, NEW_READER, open, PHONE, SAFARI, SMALL, test, type Page } from "./reader";
import { first, highest, LANGS, latest, runs, silent, valuesMarked } from "./truth";

const longest = highest(runs, (run) => run.rows.length),
  long = `film/${longest.film.id}/`,
  marked = valuesMarked("red")[0] ?? valuesMarked("grey")[0],
  markedWeek = `week/${marked[0]}/`;
const inside = (page: Page, box: { x: number; y: number; width: number; height: number }) => {
  const { width, height } = page.viewportSize()!;
  return box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
};

for (const lang of LANGS)
  test.describe(lang, () => {
    const say = (en: string, ar: string) => (lang === "ar" ? ar : en);

    /** Waits for a step on its page, and checks that its card stands whole on the screen and off the control it lights. */
    const stands = async (page: Page, step: number) => {
      const tour = page.getByRole("dialog"),
        spot = page.locator("#tour .spot");
      await expect(tour.getByRole("progressbar")).toHaveJSProperty("value", step, { timeout: 15_000 }); // a step may open the longest page of the site
      await expect(spot).toBeVisible();
      await expect(async () => {
        const [card, lit] = [(await tour.boundingBox())!, (await spot.boundingBox())!];
        expect(inside(page, card), `step ${step} fits the screen`).toBe(true);
        expect(card.x < lit.x + lit.width && lit.x < card.x + card.width && card.y < lit.y + lit.height && lit.y < card.y + card.height, `step ${step} covers its control`).toBe(false);
      }).toPass();
    };
    const pages = ["", "", "", "films/", "films/", "films/", "compare/", "compare/"];

    test.describe("a first visit", () => {
      test.use({ storageState: NEW_READER });
      for (const size of [DESKTOP, SMALL])
        test(`is led over the real pages by Next, once, at ${size.width} px`, ALL, async ({ page }) => {
          await page.setViewportSize(size);
          await open(page, `/${lang}/`);
          const tour = page.getByRole("dialog"),
            next = tour.locator("[data-next]");
          for (const [i, path] of pages.entries()) {
            await stands(page, i + 1);
            expect(new URL(page.url()).pathname).toBe(`/${lang}/${path}`);
            await expect(next).toHaveText(i < 7 ? say("Next", "التالي") : say("Finish", "إنهاء"), { useInnerText: true });
            await next.click();
          }
          await expect(tour).toBeHidden();
          await expect(page.locator("#films li")).toHaveCount(2);
          await open(page, `/${lang}/`);
          await expect(tour).toBeHidden();
        });
      test("to another page than the week's opens no tour", async ({ page }) => {
        await open(page, `/${lang}/trends/`);
        await expect(page.getByRole("dialog")).toBeHidden();
      });
    });

    test("the tour from the FAQ follows the reader's own presses, goes back step by step and can be skipped", ALL, async ({ page }) => {
      test.setTimeout(90_000); // some thirty pages, one after another, on a machine that may be busy
      const tour = page.getByRole("dialog"),
        box = page.locator("tbody tr:visible .pick label");
      const start = async () => {
        await open(page, `/${lang}/faq/`);
        await page.getByRole("button", { name: say("Take the tour", "ابدأ الجولة") }).click();
        await stands(page, 1);
      };
      await start();
      for (const step of [2, 3]) {
        await tour.locator("[data-next]").click();
        await stands(page, step);
      }
      await page.locator('.nav a[href$="/films/"]').click();
      await stands(page, 4);
      await box.nth(1).click();
      await stands(page, 5);
      await box.nth(3).click();
      await stands(page, 6);
      await page.locator(".tray .btn").click();
      await stands(page, 7);
      for (const step of [6, 5, 4, 3, 2, 1]) {
        await tour.getByRole("button", { name: say("Back", "السابق") }).click();
        await stands(page, step);
        if (step > 3) await expect(page.locator(".pick :checked")).toHaveCount(step - 4);
      }
      await tour.getByRole("button", { name: say("Skip tour", "تخطّي الجولة") }).click();
      await expect(tour).toBeHidden();
      await start();
      await page.keyboard.press("Escape");
      await expect(tour).toBeHidden();
      await start();
      await open(page, `/${lang}/trends/`); // a reader who goes elsewhere has left it
      await expect(tour).toBeHidden();
      await open(page, `/${lang}/`);
      await expect(tour).toBeHidden();
    });

    test("each mark, and each change without a percentage, opens its reason, whole, inside the screen", ALL, async ({ page }) => {
      test.setTimeout(90_000); // every mark of four pages, one by one, on a machine that may be busy
      for (const [path, size] of [
        [markedWeek, DESKTOP],
        [markedWeek, SMALL],
        ["faq/", PHONE],
        [long, PHONE],
      ] as const) {
        await page.setViewportSize(size);
        await open(page, `/${lang}/${path}`);
        for (const more of await page.locator("summary:visible").all()) await more.click();
        const all = page.locator("main :is(.mark, button.dlt):visible"),
          wrong: string[] = [];
        if (path !== long) expect(await all.count(), path).toBeGreaterThan(0);
        for (const mark of await all.all()) {
          await mark.focus();
          await page.keyboard.press("Enter");
          const box = page.locator(".why:popover-open");
          await expect(box).toHaveCount(1);
          if (
            !inside(page, (await box.boundingBox())!) ||
            !(await mark.getAttribute("aria-label"))!.startsWith((await box.locator("b").first().innerText()).trim())
          )
            wrong.push(`${path}: ${await box.innerText()}`);
          await page.keyboard.press("Escape");
          await expect(box).toHaveCount(0);
        }
        expect(wrong).toEqual([]);
      }
    });

    test("every old address of an answer still opens it, in sight, though the type comes late", ALL, async ({ page, browserName }) => {
      test.setTimeout(60_000); // a visit an address, each with its type held back
      const OLD = [
        "source",
        "checks",
        "missing",
        "red-mark",
        "amber-mark",
        "grey-ring",
        "plus",
        "first-full-week",
        "hold",
        "top-pct",
        "same-week",
        "download",
        "corrections",
        "posters",
        "privacy",
        "g-data",
        "g-marks",
        "g-metrics",
        "g-reuse",
        "g-week",
        "blue-tick",
        "split-bar",
        "g-compare",
        "by-country",
        "down",
        "how-compare",
      ];
      await page.route("**/*.woff2", async (route) => {
        await new Promise((done) => setTimeout(done, 300));
        await route.continue();
      });
      const lost: string[] = [];
      for (const id of browserName === "chromium" ? OLD : ["hold", "same-week", "privacy"]) {
        await page.goto("about:blank");
        await open(page, `/${lang}/faq/#${id}`);
        const seen = await page.evaluate((id) => {
          const term = document.getElementById(id)?.querySelector("h2, h3, dt") ?? document.getElementById(id),
            box = term?.getBoundingClientRect();
          return !!box && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight && !!term!.textContent!.trim();
        }, id);
        if (!seen) lost.push(id);
      }
      expect(lost).toEqual([]);
    });
  });

test("a mark answers a finger, and a mouse that rests on it", ALL, async ({ browser, browserName, baseURL }) => {
  const [end, path] = marked,
    name = { country: "th .about", title: ".name", rating: "th .about", weeks_in_release: "th .about" }[path.split("/")[2]] ?? "";
  for (const hasTouch of [false, true]) {
    const page = await (
      await browser.newContext({
        baseURL,
        hasTouch,
        viewport: DESKTOP,
        storageState: { cookies: [], origins: [{ origin: baseURL!, localStorage: [{ name: "sbo-tour", value: "seen" }] }] },
      })
    ).newPage();
    await page.route(/posters|tmdb/, (route) => route.abort());
    await open(page, `/en/week/${end}/`);
    const mark = page.locator(`tr[data-rank='${path.split("/")[1]}']:visible ${name} .mark`).first(),
      box = page.locator(".why:popover-open");
    const { x, y } = (await mark.boundingBox())!;
    if (hasTouch)
      await page.touchscreen.tap(x - 5, y - 5); // beside the dot: a finger is no pointer
    else await page.mouse.move(x + 4, y + 4);
    await expect(box, browserName).toBeVisible();
    if (!hasTouch) {
      await page.mouse.down();
      await page.mouse.up();
      await expect(box).toBeVisible(); // a click on a box the mouse opened keeps it
    }
    if (hasTouch) await page.touchscreen.tap(5, 400);
    else await page.mouse.move(5, 400);
    if (hasTouch) await expect(box).toBeHidden();
    expect(new URL(page.url()).pathname).toBe(`/en/week/${end}/`); // the row under the mark was not pressed
    await page.context().close();
  }
});

test("the bare address opens the language picked before, else the browser's", FIREFOX, async ({ page, browser, baseURL }) => {
  for (const [locale, lang] of [
    ["ar-SA", "ar"],
    ["en-US", "en"],
    ["fr-FR", "en"],
  ]) {
    const reader = await (await browser.newContext({ baseURL, locale })).newPage();
    await reader.goto("/");
    await expect(reader).toHaveURL(`/${lang}/`);
    await reader.context().close();
  }
  await open(page, `/en/${long}`);
  await page.locator("a[data-lang]").click();
  await expect(page).toHaveURL(`/ar/${long}`); // the same page
  await page.goto("/");
  await expect(page).toHaveURL("/ar/");
});

test("with scripts off the bare address offers both languages, and a week is whole", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ baseURL, javaScriptEnabled: false, viewport: PHONE })).newPage();
  await page.goto("/");
  for (const lang of LANGS) await expect(page.locator(`a.btn[href="/${lang}/"]`)).toBeVisible();
  await page.locator('a.btn[href="/en/"]').click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.locator("tbody tr:visible")).toHaveCount(latest.entries.length);
  await page.locator("summary").first().click();
  await expect(page.locator("tr:visible .more:visible")).toHaveCount(3);
  await page.context().close();
});

test("where nothing can be stored the site still works, and no tour follows the reader about", async ({ browser, baseURL }) => {
  const page = await (await browser.newContext({ baseURL })).newPage(),
    errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    for (const store of ["localStorage", "sessionStorage"])
      Object.defineProperty(window, store, {
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      });
  });
  await page.goto("/en/faq/");
  await expect(page.getByRole("button", { name: "Take the tour" })).toBeHidden(); // it could not go past its first page
  await page.goto("/");
  await expect(page).toHaveURL("/en/");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.locator("a[data-lang]").click();
  await expect(page).toHaveURL("/ar/");
  expect(errors).toEqual([]);
  await page.context().close();
});

test("a poster covers its film's title; one that does not load leaves it to be read", SAFARI, async ({ page, context }) => {
  const picture = { contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><path d="M0 0h20v30H0z"/></svg>' };
  for (const where of ["**/posters/**", "**/image.tmdb.org/**"]) await context.route(where, (route) => route.fulfill(picture));
  await open(page, "/en/films/");
  const film = await page.locator("tr:has(.pbox img) .open").first().getAttribute("href"),
    poster = page.locator(`tr:has([href="${film}"]) .pbox`);
  /** What a reader sees in its middle, under the row's own link. */
  const onTop = () =>
    poster.evaluate((box) => {
      const { x, y, width, height } = box.getBoundingClientRect();
      return document.elementsFromPoint(x + width / 2, y + height / 2).find((el) => box.contains(el))!.tagName;
    });
  expect(await onTop()).toBe("IMG");
  for (const where of ["**/posters/**", "**/image.tmdb.org/**"]) await context.route(where, (route) => route.abort());
  await page.reload();
  await expect(poster.locator("img")).toHaveCount(0);
  await expect(poster.locator("span")).toBeVisible();
});

test("nothing jumps while a page loads", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => {
    Object.assign(window, { jumped: 0 });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) (window as unknown as { jumped: number }).jumped += (entry as unknown as { value: number }).value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  const jumps = async (paths: string[], late: RegExp, most: number) => {
    await page.route(late, async (route) => {
      await new Promise((done) => setTimeout(done, 400));
      await route.fallback();
    });
    for (const path of paths) {
      await open(page, path);
      await page.waitForLoadState("networkidle");
      expect(await page.evaluate(() => (window as unknown as { jumped: number }).jumped), path).toBeLessThan(most);
    }
  };
  // the pictures alone: a week's name can take one line more in the stand-in type of a first visit
  await page.route(/woff/, (route) => route.abort());
  await jumps(["/en/", "/ar/", `/ar/${long}`, "/en/films/", "/ar/faq/", "/en/trends/", `/en/compare/?f=${longest.id}`], /posters|tmdb/, 0.02);
  await page.unrouteAll();
  await jumps([`/ar/${long}`, "/en/films/", "/ar/faq/", "/en/trends/"], /woff2/, 0.1); // the type itself: the web's own limit for a good page
});

test("a short page keeps its footer at the foot of the screen, and Tab reaches the figures first", async ({ page }) => {
  await open(page, `/en/week/${silent[0] ?? first.end_date}/`);
  const foot = await page.locator("body > footer").evaluate((el) => el.getBoundingClientRect().bottom);
  expect(foot).toBeGreaterThanOrEqual(DESKTOP.height - 1);
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip")).toBeFocused();
  await expect(page.locator(".skip")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("a reader who asked for less motion gets none", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, `/en/compare/?f=${longest.id}`);
  await page.getByRole("button", { name: "Earlier week" }).click();
  expect(await page.evaluate(() => document.getAnimations().filter((one) => Number(one.effect!.getComputedTiming().duration) > 1).length)).toBe(0);
});

test("on paper every page is dark on white, whole, and without its buttons", async ({ page }) => {
  await page.setViewportSize({ width: 718, height: 1000 }); // A4 less its margins
  for (const lang of LANGS)
    for (const path of ["", markedWeek, long, "films/", "saudi-films/", "trends/", `compare/?f=${runs[0].id}&vs=${runs[1].id}`]) {
      await open(page, `/${lang}/${path}`);
      if (path.startsWith("compare")) await expect(page.locator("#waiting")).toHaveCount(0);
      await page.emulateMedia({ media: "print" });
      expect.soft(await faultsOf(page), `/${lang}/${path}`).toEqual([]);
      expect
        .soft(await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.body).color]), path)
        .toEqual(["rgb(255, 255, 255)", "rgb(10, 36, 23)"]);
      await expect.soft(page.locator(".nav, .lang, .btn, .seg, input:not([type=range]), select, .tray").filter({ visible: true }), path).toHaveCount(0);
      await page.emulateMedia({ media: null });
    }
});
