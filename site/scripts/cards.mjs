// After `astro build`: photographs every /card/ page into dist/cards/ as a 1200 x 630 PNG, then removes the pages.
// Chrome draws them, because it shapes Arabic and mixed-direction text correctly. A card is drawn again only
// when its page changed: finished pictures are kept in .cards-cache/.
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const dist = path.resolve("dist"), cache = path.resolve(".cards-cache"), SITE = "http://card.test";
const cards = fs.globSync("dist/card/*/*/index.html").map((page) => {
  const [lang, id] = page.split(path.sep).slice(-3), html = fs.readFileSync(page);
  return {
    url: `${SITE}/card/${lang}/${id}/index.html`, out: path.join(dist, "cards", id === "site" ? `${lang}.png` : path.join(lang, `${id}.png`)),
    kept: path.join(cache, `${createHash("sha256").update(html).digest("hex").slice(0, 24)}.png`),
  };
});
fs.mkdirSync(cache, { recursive: true });

const fresh = cards.filter(({ kept }) => !fs.existsSync(kept));
if (fresh.length) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : "chrome" });
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 } });
  await context.route(`${SITE}/**`, (route) => route.fulfill({ path: path.join(dist, new URL(route.request().url()).pathname) }));
  await Promise.all(Array.from({ length: 4 }, async () => {
    const page = await context.newPage();
    for (let card = fresh.pop(); card; card = fresh.pop()) {
      await page.goto(card.url);
      await page.evaluate("document.fonts.ready.then(() => null)");
      await page.screenshot({ path: card.kept });
    }
  }));
  await browser.close();
}
let largest = 0;
for (const { kept, out } of cards) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(kept, out);
  largest = Math.max(largest, fs.statSync(out).size);
}
fs.rmSync(path.join(dist, "card"), { recursive: true, force: true });
console.log(`cards: ${cards.length} pictures, largest ${Math.round(largest / 1024)} KB`);
