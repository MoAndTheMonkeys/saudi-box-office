// What a reader cannot read or press: a page that runs sideways, words cut off or drawn over one another, a control too
// small for a finger. Measured in the browser.
import { read } from "./documents";
import type { Page } from "./reader";

function faults() {
  const out = new Set<string>(),
    root = document.documentElement,
    screen = root.clientWidth;
  if (root.scrollWidth > screen) out.add(`the page runs ${root.scrollWidth - screen} px sideways`);
  const styles = new Map<Element, CSSStyleDeclaration>(),
    style = (el: Element) => styles.get(el) ?? styles.set(el, getComputedStyle(el)).get(el)!;
  const around = (el: Element) => {
    const all = [el];
    while (all.at(-1)!.parentElement !== document.body) all.push(all.at(-1)!.parentElement!);
    return all;
  };
  /** What can be seen of a box inside all that cuts it, and whether some of it is lost with no dots to say so and no way to scroll there. */
  const visible = (el: Element, { left, right, top, bottom }: DOMRect) => {
    let lost = false,
      loose = false;
    for (const at of around(el)) {
      const { overflowX, overflowY, textOverflow, webkitLineClamp } = style(at),
        room = at.getBoundingClientRect();
      if (overflowX === "visible") continue;
      loose ||= /auto|scroll/.test(overflowX + overflowY) || textOverflow === "ellipsis" || webkitLineClamp !== "none";
      lost ||= !loose && (left < room.left - 1 || right > room.right + 1 || top < room.top - 4 || bottom > room.bottom + 4);
      [left, right, top, bottom] = [Math.max(left, room.left), Math.min(right, room.right), Math.max(top, room.top), Math.min(bottom, room.bottom)];
    }
    return { left, right, top, bottom, lost: lost || (!loose && (left < -0.5 || right > screen + 0.5)) };
  };
  const seen: { words: string; el: Element; left: number; right: number; top: number; bottom: number }[] = [];
  const walk = document.createTreeWalker(document.querySelector("dialog:modal") ?? document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const words = node.textContent!.trim(),
      el = node.parentElement!,
      range = document.createRange();
    // not the words for a screen reader alone, nor the card a poster covers, whose title stands beside it
    if (!words || !el.checkVisibility() || el.closest(".pbox") || around(el).some((at) => style(at).clipPath.startsWith("inset(50%"))) continue;
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      const { left, right, top, bottom, lost } = visible(el, box),
        high = box.height * 0.22; // a line keeps room over and under its letters
      if (lost) out.add(`"${words}" is cut`);
      if (right - left > 1 && bottom - top > 2)
        seen.push({
          words: `"${words}"`,
          el,
          left: left + 0.5,
          right: right - 0.5,
          top: Math.max(top, box.top + high),
          bottom: Math.min(bottom, box.bottom - high),
        });
    }
  }
  for (const el of document.querySelectorAll("main:not(:has(dialog:modal)):not(:has(~ dialog:modal)) .mark"))
    if (el.checkVisibility()) seen.push({ words: "a mark", el, ...visible(el, el.getBoundingClientRect()) });
  seen.sort((a, b) => a.top - b.top);
  for (const [i, a] of seen.entries())
    for (let j = i + 1; j < seen.length && seen[j].top < a.bottom; j++) {
      const b = seen[j];
      if (a.el !== b.el && a.left < b.right && b.left < a.right && a.bottom > a.top && b.bottom > b.top) out.add(`${a.words} lies on ${b.words}`);
    }
  return [...out];
}
export const faultsOf = (page: Page) => page.evaluate(faults);

/** The controls whose middle, 24 px wide, belongs in part to another control: a finger there would press the wrong one.
 *  Not a link inside a sentence, nor a dot of the Saudi films chart, whose film the table below links too. */
export const missed = (page: Page) =>
  page.evaluate(() => {
    const CONTROL = "a[href], button, summary, select, input, label",
      out: string[] = [],
      name = (el: Element) => `${el.tagName} ${el.className} "${el.getAttribute("aria-label") ?? el.textContent!.trim()}"`;
    for (const el of document.querySelectorAll(CONTROL)) {
      if (!el.checkVisibility() || el.matches(":disabled, .skip, .open, input, .field a, small a, p a")) continue;
      el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      const { x, y, width, height } = el.getBoundingClientRect(),
        wide = width >= 24 ? 0 : 11,
        high = height >= 24 ? 0 : 11;
      for (const [dx, dy] of [
        [0, 0],
        [-wide, 0],
        [wide, 0],
        [0, -high],
        [0, high],
      ]) {
        const hit = document.elementFromPoint(x + width / 2 + dx, y + height / 2 + dy)?.closest(CONTROL);
        if (hit && !el.contains(hit) && !hit.contains(el)) out.push(`${name(el)} under ${name(hit)}`);
      }
    }
    return [...new Set(out)];
  });

/** Lays the main part of many pages, one by one, in the place of the open one's, and hands each over: a moment a page,
 *  where a visit takes a second. The pages are of the kind that is open, so its styles are theirs. */
export async function eachOf(page: Page, paths: string[], look: (path: string) => Promise<void>) {
  const mains = await read(page, paths, (doc) => doc.querySelector("main")!.outerHTML);
  for (const [i, main] of mains.entries()) {
    await page.evaluate((html) => {
      document.querySelector("main")!.outerHTML = html;
    }, main);
    await look(paths[i]);
  }
}
