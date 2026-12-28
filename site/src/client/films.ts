// The films list at work (FilmList.astro): it orders and hides the rows the page was built with. What is chosen stands in
// the form and in the ticks, and the address repeats it, so a link, a reload and the other language open the same list.
import { count, t, type Lang } from "../lib/fmt";
import { fold } from "../lib/search";
import { act } from "./act";

const MOST = 5, SHOWN = 50; // films compared at once; rows before "Show all" (as the style's n + 51)
const lang = document.documentElement.lang as Lang;
const root = document.querySelector<HTMLElement>("[data-films]")!;
const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
const form = find<HTMLFormElement>("form"), table = find<HTMLTableElement>("table"), body = table.tBodies[0];
const tray = find(".tray"), limit = tray.querySelector<HTMLElement>("small")!, upTo = limit.textContent, more = find("[data-all]"), turn = find("[data-turn]"), clear = find("[type=reset]");
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement & HTMLSelectElement | null;
const search = field("find")!, sort = field("sort")!, now = field("now")!;
const filters = ["year", "country", "rating"].map(field).filter((select) => select !== null);
const rows = [...body.rows].map((tr) => ({ tr, box: tr.querySelector("input")!, name: tr.querySelector("bdi")!.textContent, values: tr.dataset.v!.split(" ").map(Number) }));
const byRun = new Map(rows.map((row) => [row.box.value, row]));

let picked: string[] = []; // the runs ticked, in that order: Compare judges the first against the others
let up = false;
const rises = () => ["rank", "title", "country", "rating"].includes(sort.value); // the way a first look at a column runs

function order() {
  const key = sort.selectedIndex, sign = up ? 1 : -1;
  // an unknown value, "-", is no number and stands last either way
  const sorted = [...rows].sort(({ values: { [key]: a } }, { values: { [key]: b } }) => Number(isNaN(a)) - Number(isNaN(b)) || (isNaN(a) ? 0 : sign * (a - b)));
  if (sorted.some(({ tr }, i) => tr !== body.rows[i])) body.append(...sorted.map(({ tr }) => tr));
  table.dataset.by = sort.value;
  turn.classList.toggle("up", up);
  turn.ariaLabel = up ? t(lang, "Ascending order, reverse it", "ترتيب تصاعدي، اعكسه") : t(lang, "Descending order, reverse it", "ترتيب تنازلي، اعكسه");
  for (const button of table.querySelectorAll<HTMLElement>("[data-key]")) {
    const th = button.parentElement!;
    if (button.dataset.key === sort.value) th.ariaSort = up ? "ascending" : "descending"; else th.removeAttribute("aria-sort");
  }
}

function filter() {
  const words = fold(search.value), chosen = filters.filter((select) => select.value);
  let shown = 0;
  for (const { tr } of rows) {
    const { dataset } = tr;
    tr.hidden = !(dataset.find!.includes(words) && (!now.checked || dataset.now) && chosen.every((select) => dataset[select.name] === select.value));
    shown += Number(!tr.hidden);
  }
  find("[data-count]").textContent = count(shown, "film", lang);
  find(".none").hidden = shown > 0;
  table.hidden = !shown;
  more.querySelector("span")!.textContent = String(shown);
  more.hidden = shown <= SHOWN || "open" in table.dataset;
  clear.hidden = !words && !now.checked && !chosen.length;
  for (const link of root.querySelectorAll<HTMLElement>("a[data-year]")) link.ariaCurrent = String(link.dataset.year === field("year")!.value);
}

const CROSS = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="m1 1 8 8M9 1 1 9"/></svg>';
function choose() {
  for (const { box } of rows) {
    box.checked = picked.includes(box.value);
    box.disabled = !box.checked && picked.length === MOST;
  }
  tray.hidden = !picked.length;
  limit.textContent = picked.length === 1 ? limit.dataset.more! : upTo;
  tray.querySelector("ul")!.replaceChildren(...picked.map((run) => {
    const item = document.createElement("li"), button = document.createElement("button"), name = document.createElement("bdi");
    name.textContent = byRun.get(run)!.name;
    button.type = "button";
    button.value = run;
    button.ariaLabel = `${t(lang, "Remove", "إزالة")} ${name.textContent}`;
    button.innerHTML = CROSS;
    button.prepend(name);
    item.append(button);
    return item;
  }));
  const films = lang === "ar" && picked.length < 3 ? ["", "فيلمًا واحدًا", "فيلمين"][picked.length] : count(picked.length, "film", lang); // after a verb Arabic bends the first two
  tray.querySelector("a")!.textContent = `${t(lang, "Compare", "قارن")} ${films}`;
}

/** Writes the state to the address, to the link to Compare and to the link to the page's other language. */
function save() {
  const params = new URLSearchParams();
  const [first, ...rest] = picked;
  if (first) params.set("f", first);
  if (rest.length) params.set("vs", rest.join(","));
  const link = tray.querySelector("a")!;
  link.search = params.toString();
  if (sort.value !== "total") params.set("sort", sort.value);
  if (up !== rises()) params.set("dir", up ? "asc" : "desc");
  for (const { name, value } of [search, ...filters]) if (value) params.set(name, value);
  if (now.checked) params.set("now", "1");
  if ("open" in table.dataset) params.set("all", "1");
  const query = String(params) && `?${params}`;
  try { history.replaceState(null, "", location.pathname + query); } catch { /* Safari refuses the 101st change in 30 seconds: the next one carries it */ }
  for (const other of document.querySelectorAll<HTMLAnchorElement>("a[data-lang]")) other.search = query;
}

function load() {
  const params = new URLSearchParams(location.search);
  search.value = params.get("find") ?? "";
  now.checked = params.get("now") === "1";
  for (const select of [...filters, sort]) {
    select.value = params.get(select.name) ?? "";
    if (select.selectedIndex < 0) select.selectedIndex = 0;
  }
  up = params.has("dir") ? params.get("dir") === "asc" : rises();
  if (params.get("all") === "1") table.dataset.open = "";
  picked = [...new Set([params.get("f") ?? "", ...(params.get("vs") ?? "").split(",")])].filter((run) => byRun.has(run)).slice(0, MOST);
}

function sortBy(key: string) {
  up = key === sort.value ? !up : (sort.value = key, rises());
  act("sort", key);
  order();
  save();
  if (table.getBoundingClientRect().top < 0) table.scrollIntoView(); // the heading pressed stays on the screen far down the list
}
function toggle(run: string) {
  picked = picked.includes(run) ? picked.filter((other) => other !== run) : [...picked, run];
  choose();
  save();
}

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("reset", (event) => {
  event.preventDefault(); // the order is not a filter, and stays
  search.value = "";
  now.checked = false;
  for (const select of filters) select.value = "";
  filter();
  save();
  search.focus();
});
form.addEventListener("input", ({ target }) => {
  const { name, value } = target as HTMLInputElement;
  if (target === sort) { up = rises(); order(); act("sort", value); } else filter();
  if (target !== sort && target !== search) act("filter", target === now ? name : `${name} ${value}`);
  save();
});
turn.addEventListener("click", () => sortBy(sort.value));
table.tHead!.addEventListener("click", ({ target }) => {
  const key = (target as Element).closest<HTMLElement>("[data-key]")?.dataset.key;
  if (key) sortBy(key);
});
body.addEventListener("change", ({ target }) => toggle((target as HTMLInputElement).value));
tray.addEventListener("click", ({ target }) => {
  const button = (target as Element).closest("button");
  if (!button) return;
  toggle(button.value);
  (tray.querySelector("button") ?? search).focus(); // the button pressed is gone
});
more.addEventListener("click", () => {
  const next = rows.map(({ tr }) => tr).filter((tr) => !tr.hidden).sort((a, b) => a.sectionRowIndex - b.sectionRowIndex)[SHOWN];
  table.dataset.open = "";
  more.hidden = true;
  next.querySelector("a")!.focus({ preventScroll: true });
  save();
});
root.addEventListener("click", (event) => {
  const year = (event.target as Element).closest<HTMLElement>("a[data-year]")?.dataset.year, select = field("year")!;
  if (!year) return;
  event.preventDefault();
  select.value = select.value === year ? "" : year;
  filter();
  save();
});

load();
order();
filter();
choose();
save();
