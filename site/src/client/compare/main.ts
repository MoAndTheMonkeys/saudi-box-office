// Compare: the films and the week a reader chose, kept in the address, and the race, chart and tables drawn from them.
import { rowAt, sharedWeek, span, unpack, type Bench, type Packed } from "./run.ts";
import { add, figureOf, judge, listLink, MOST, readView, remove, writeView, type View } from "./view.ts";
import { lineNames, paceChart, weekScale } from "./pace.ts";
import { picker } from "./picker.ts";
import { rows, sentence } from "./race.ts";
import { everyWeek, keyNumbers, report } from "./tables.ts";
import { dates, lang, poster, say, title } from "./words.ts";
import { act } from "../act.ts";

const page = document.getElementById("compare")!;
const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function start(bench: Bench) {
  const comparison = get("comparison"), chooser = get("picker"), dialog = get<HTMLDialogElement>("adding"), films = get("films"), more = get("add"), chart = get("chart"), slider = get<HTMLInputElement>("slider");
  const share = get("share"), shared = get<HTMLOutputElement>("shared");
  let view: View = readView(location.search, (id) => bench.runs.has(id)), week = 1;
  const runs = () => view.films.map((id) => bench.runs.get(id)!);

  function save() {
    const search = writeView(view);
    if (search !== location.search) {
      shared.textContent = "";
      try { history.replaceState(null, "", location.pathname + search); } catch { /* Safari refuses the 101st change in 30 seconds: the next one carries it */ }
    }
    for (const other of document.querySelectorAll<HTMLAnchorElement>("a[data-lang]")) other.search = search;
  }
  function drawChart() {
    if (!view.films.length) return;
    const label = `${runs().map(title).join(say(", ", "، "))}: ${get("pace").textContent}`;
    get("names").innerHTML = lineNames(runs().map(title), chart.clientWidth);
    chart.innerHTML = paceChart(runs(), runs().map(title), week, figureOf(view), chart.clientWidth, lang, label, say("Week", "الأسبوع"), chart.clientWidth < 520 ? 200 : 230);
  }
  /** What changes with the week. */
  function drawWeek() {
    const of = figureOf(view), last = span(runs());
    if (!view.week || view.week > last) view = { ...view, week: sharedWeek(runs()) };
    week = view.week!;
    get("week").textContent = `${say("Week", "الأسبوع")} ${week}`;
    for (const step of page.querySelectorAll<HTMLElement>("[data-step]")) step.ariaDisabled = String(step.dataset.step === "-1" ? week <= 1 : week >= last);
    get("sentence").innerHTML = sentence(runs(), week, of);
    films.innerHTML = rows(bench, runs(), week, of);
    slider.max = String(last);
    slider.value = String(week);
    slider.ariaValueText = get("week").textContent;
    const ends = runs().flatMap((run) => rowAt(run, week)?.end ?? []);
    get("basis").innerHTML = ends.length ? `${say("Based on:", "بناءً على:")} ${dates(ends)}` : "";
    get("weeks").innerHTML = everyWeek(runs(), week, of);
    drawChart();
    save();
  }
  /** What Compare does, shown on two films before a reader has chosen any. */
  function drawExample() {
    const example = get("example"), plot = example.querySelector<HTMLElement>(".plot")!, pair = pick.example, at = sharedWeek(pair);
    example.hidden = false;
    example.querySelector(".pair")!.innerHTML = pair.map(poster).join("");
    example.querySelector(".says")!.innerHTML = sentence(pair, at, "cum_revenue");
    example.querySelector(".names")!.innerHTML = lineNames(pair.map(title), plot.clientWidth);
    plot.innerHTML = paceChart(pair, pair.map(title), at, "cum_revenue", plot.clientWidth, lang, pair.map(title).join(say(", ", "، ")), say("Week", "الأسبوع"), 190);
  }
  function draw() {
    const chosen = view.films.length > 0;
    comparison.hidden = !chosen;
    get("intro").hidden = chosen;
    get("heading").classList.toggle("vh", chosen); // the sentence stands in its place
    (chosen ? dialog : page).append(chooser);
    pick.open(runs());
    if (!chosen) {
      drawExample();
      return save();
    }
    more.hidden = view.films.length === MOST;
    for (const input of comparison.querySelectorAll<HTMLInputElement>("[type=radio]")) input.checked = input.value === (input.name === "measure" ? (view.tickets ? "tix" : "sar") : view.weekly ? "wk" : "cum");
    get("pace").textContent = view.weekly ? say("Each week, by week of run", "كل أسبوع حسب أسبوع العرض") : say("Total so far, by week of run", "الإجمالي حتى الآن حسب أسبوع العرض");
    const bar = view.tickets ? say("tickets", "التذاكر") : say("revenue in SAR", "الإيراد بالريال");
    get("measured").textContent = view.weekly ? say(`Bar: ${bar} in the week compared`, `الشريط: ${bar} في الأسبوع المقارَن`) : say(`Bar: total ${bar} through the week compared`, `الشريط: إجمالي ${bar} حتى الأسبوع المقارَن`);
    comparison.classList.toggle("alone", view.films.length === 1);
    get("unit").textContent = view.tickets ? say("Tickets", "التذاكر") : say("SAR", "ريال");
    get("leader").textContent = `◆ ${say(`highest of the ${view.films.length}`, `الأعلى بين ${view.films.length}`)}`;
    get("kpis").innerHTML = report(bench, runs());
    get("keys").innerHTML = keyNumbers(bench, runs());
    drawWeek();
  }
  const read = (to: number) => {
    const at = Math.max(1, Math.min(span(runs()), to));
    if (at === week) return;
    view = { ...view, week: at };
    drawWeek();
  };

  const pick = picker(chooser, bench, (id) => {
    view = add(view, id);
    act("compare", id);
    dialog.close();
    draw();
    // the pressed button is gone: the keyboard goes to where the next film is added, or to the film just added
    (more.hidden ? films.querySelector<HTMLElement>("li:last-child a")! : more).focus({ preventScroll: true });
    if (view.films.length === 1) scrollTo({ top: 0, behavior: "instant" });
  });
  get("example").querySelector("button")!.addEventListener("click", () => {
    view = { ...view, films: pick.example.map((run) => run.id), week: null };
    act("compare", "example");
    draw();
    more.focus({ preventScroll: true });
    scrollTo({ top: 0, behavior: "instant" });
  });
  more.addEventListener("click", () => {
    pick.open(runs());
    dialog.showModal();
    chooser.querySelector("input")!.focus();
  });
  dialog.querySelector("[data-close]")!.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });

  films.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-judge], [data-remove]"), id = button?.closest("li")!.dataset.film;
    if (!button || !id) return;
    const place = view.films.indexOf(id), judged = "judge" in button.dataset;
    view = judged ? judge(view, id) : remove(view, id);
    draw();
    const next = !view.films.length ? chooser.querySelector("input")! : judged ? films.children[place].querySelector<HTMLElement>("[data-judge]")! : more;
    next.focus({ preventScroll: true });
    if (!view.films.length) scrollTo({ top: 0, behavior: "instant" });
  });
  comparison.addEventListener("change", (event) => {
    const { name, value } = event.target as HTMLInputElement;
    if (name === "measure") view = { ...view, tickets: value === "tix" };
    else if (name === "mode") view = { ...view, weekly: value === "wk" };
    else return;
    act("compare-view", value);
    draw();
  });
  for (const step of page.querySelectorAll<HTMLElement>("[data-step]")) step.addEventListener("click", () => read(week + Number(step.dataset.step)));

  // the chart is a slider: the keyboard moves the native one laid over it, a pointer moves the week under it
  slider.addEventListener("input", () => read(Number(slider.value)));
  slider.addEventListener("keydown", (event) => { // WebKit's slider does not turn with the page: left is later in Arabic
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!by) return;
    event.preventDefault();
    read(week + (lang === "ar" ? -by : by));
  });
  const scrub = (event: PointerEvent) => {
    const box = chart.getBoundingClientRect(), x = lang === "ar" ? box.right - event.clientX : event.clientX - box.left, scale = weekScale(box.width, runs(), lang);
    read(Math.round(1 + (x - scale(1)) / (scale(2) - scale(1))));
  };
  chart.addEventListener("pointerdown", scrub);
  chart.addEventListener("pointermove", (event) => { if (event.buttons || event.pointerType === "mouse") scrub(event); });
  new ResizeObserver(() => (view.films.length ? drawChart() : drawExample())).observe(page);

  // the share sheet, else the clipboard, else the address itself to copy by hand
  share.addEventListener("click", () => {
    act("share", view.films.join(" "));
    const url = location.href, show = () => { shared.textContent = url; };
    if ("share" in navigator) navigator.share({ title: runs().map(title).join(" · "), url }).catch(() => { /* the reader closed the sheet */ });
    else if ("clipboard" in navigator) (navigator as Navigator).clipboard.writeText(url).then(() => { shared.textContent = say("Link copied", "تم نسخ الرابط"); }, show);
    else show();
  });

  draw();
}

// an old link to the board leads to the films list, with the films it had ticked
const search = new URLSearchParams(location.search), list = search.get("f") && search.get("board") !== "1" ? null : listLink(location.search);
if (list !== null) location.replace(`/${lang}/films/${list && `?${list}`}`);
else {
  const waiting = get("waiting");
  fetch(page.dataset.src!).then((answer) => {
    if (!answer.ok) throw new Error(`${answer.status} for the comparison's data`);
    return answer.json() as Promise<Packed>;
  }).then((packed) => { start(unpack(packed)); waiting.remove(); }).catch((error: unknown) => {
    waiting.textContent = waiting.dataset.failed!;
    console.error(error);
  });
}
