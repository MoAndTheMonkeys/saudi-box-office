# What there is to look at

Every address below stands under `/en/` and `/ar/`. `sbo.mjs states` gives today's example of each state in *italics*. The proof stands in `site/tests/`: `pages.spec.ts` for what is true of every page, the `.spec.ts` file named after a page for that page (`week.spec.ts`), `visit.spec.ts` for the FAQ and what a reader does on any page (the tour, a mark's reason, the two languages, print), and the `.test.ts` files for the pure rules under them.

| Page | The question it answers | Address | States worth opening | Hooks |
| --- | --- | --- | --- | --- |
| Week | Who took the week, and was it a good week? | the bare language address (home), `week/<end>/` | *first report* (nothing before it), *the week before has no report* (no change), *no report*, *red mark* | `[data-skyline] a[data-end]`, `.market`, `.split`, `table[data-by] tr[data-rank]`, `[name=by]` |
| Film | How did this run go? | `film/<slug>/` | *each mark's colour*, *running before the first report*, *one week*, *the longest run* (the table reads down), *weeks without a report*, *no rating*, *longest titles*, *two runs* | `.hero`, `.run .chart`, `.run tr[data-end]`, `tr.out` |
| Films, Saudi films | Which films did best, by what I care about? | `films/`, `saudi-films/`, with `?find= year= country= rating= now=1 sort= dir= all=1 f= vs=` | a search with no match, five films ticked (a sixth is refused), sorted by a column a phone hides | `[data-films]`, `[name=find]`, `[name=sort]`, `[data-key]`, `tr[data-find]`, `.tray`, `[data-all]`, `a[data-year]` |
| Compare | Is my film ahead of those films at the same week of their runs? | `compare/`, with `?f=<run>&vs=<run>,<run>&m=tix&k=wk&w=<week>` | nothing chosen, *five films*, a week that one film has no figure for, *an old link to the board* (it leads to Films) | `#sentence`, `#films li[data-film]`, `[data-step]`, `#slider`, `#chart`, `#keys`, `#weeks`, `#add`, `[data-found]`, `#share` |
| Trends | When do people go, and whose films do they see? | `trends/` | the first weeks of a year, a month with some weeks missing | `.years`, `.months`, `.by table[data-by]` |
| FAQ | What does this word mean? | `faq/#<id>` | an entry reached by its link (`:target`) | the ids: `source checks how-compare how-calendar how-trends how-saudi missing blue-tick by-country red-mark amber-mark grey-ring plus down first-full-week hold top-pct same-week download corrections posters privacy`, and the groups `g-how g-data g-week g-marks g-metrics g-reuse`; `split-bar` and `g-compare` are old addresses that still open |

On every page: `[data-path]` is a mark and names the value as `data/review.json` does, `.why:popover-open` is an open reason, `[data-awaited]` the note after ten days without a report, `a[data-lang]` the language switch, `#tour` the guided tour of a first visit to the week page, with its step in `[data-at]` and the lit control under `.spot`, and `[data-replay]` its button on the FAQ.

Outside the two languages: `/` (sends a reader to the remembered language, then the browser's), the 404 page, `/cards/…png` (drawn by the build), `/data/` (five files and a README) and `site/public/_redirects`, which only Cloudflare applies.
