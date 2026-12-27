// Reads pages of the build as documents, without drawing them, so a test can go through every page of a kind.
import type { Page } from "./reader";

/** What the readers below share: a figure is one string, its text and then its marks, as truth.ts writes the same. */
function kit() {
  const seen = (el: Element | null | undefined) => {
    if (!el) return null;
    const copy = el.cloneNode(true) as Element;
    copy.querySelectorAll(".why, .vh, .mark").forEach((node) => node.remove());
    return copy.textContent!.replace(/\s+/g, " ").trim();
  };
  const marks = (el: Element) =>
    [...el.querySelectorAll(".mark")].map((mark) => {
      const [head, ...lines] = [...el.ownerDocument.getElementById(mark.getAttribute("popovertarget")!)!.children].map((line) => line.textContent!);
      if (mark.getAttribute("aria-label") !== head) throw new Error(`A mark says "${mark.getAttribute("aria-label")}" and its box "${head}"`);
      return `${mark.classList[1]}: ${head}: ${[...new Set(lines)].join(" ")}`;
    });
  const fig = (el: Element | null | undefined) => (el ? [seen(el), ...marks(el)].join(" | ") : null);
  const change = (el: Element | null | undefined) =>
    el ? [el.classList[1], seen(el), el.getAttribute("aria-label") ?? el.querySelector(".vh")!.textContent!.trim()].join(" | ") : null;
  const href = (el: Element | null | undefined) => el?.getAttribute("href") ?? null;
  const style = (el: Element | null | undefined, name: string) => (el as HTMLElement | null)?.style.getPropertyValue(name) || null;
  const each = <T>(el: ParentNode, selector: string, take: (node: Element) => T) => [...el.querySelectorAll(selector)].map(take);
  return { seen, marks, fig, change, href, style, each };
}
export type Kit = ReturnType<typeof kit>;

/** What `take` finds in each of the pages. It runs in the browser, so it can use its arguments only. */
export async function read<T>(page: Page, paths: string[], take: (doc: Document, kit: Kit) => T): Promise<T[]> {
  if (page.url() === "about:blank") await page.goto("/404.html");
  // written as text: the site's own policy forbids a page to make a function of a string
  return page.evaluate(`Promise.all(${JSON.stringify(paths)}.map(async (path) => {
    const answer = await fetch(path);
    if (!answer.ok) throw new Error(path + " answers " + answer.status);
    return (${take})(new DOMParser().parseFromString(await answer.text(), "text/html"), (${kit})());
  }))`);
}
/** The same, from the page that is open, as it stands. */
export const see = <T>(page: Page, take: (doc: Document, kit: Kit) => T): Promise<T> => page.evaluate(`(${take})(document, (${kit})())`);
