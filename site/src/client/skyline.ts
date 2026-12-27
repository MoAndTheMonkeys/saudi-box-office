// The skyline opens at its week, and the arrow keys walk along it: Tab stops at the open week only.
for (const strip of document.querySelectorAll<HTMLElement>("[data-skyline]")) {
  const weeks = [...strip.querySelectorAll("a")], open = strip.querySelector("[aria-current]")!; // newest first
  new ResizeObserver((_, first) => { // Safari runs a script before the styles are there: the first drawing is the first that can be measured
    strip.scrollLeft += open.getBoundingClientRect().left - strip.getBoundingClientRect().left - strip.clientWidth / 2;
    first.disconnect();
  }).observe(strip);
  strip.addEventListener("keydown", (event) => {
    const from = weeks.indexOf(event.target as HTMLAnchorElement), left = document.dir === "rtl" ? -1 : 1;
    const to = { ArrowLeft: from + left, ArrowRight: from - left, Home: weeks.length - 1, End: 0 }[event.key];
    if (to === undefined || event.altKey || event.ctrlKey || event.metaKey) return; // Alt with an arrow is the browser's Back
    event.preventDefault();
    if (!weeks[to]) return;
    weeks[from].tabIndex = -1;
    weeks[to].tabIndex = 0;
    weeks[to].focus();
  });
}
