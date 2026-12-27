---
name: verify-sbo
description: Drive the built SBO Saudi Box Office website the way a reader does (English and Arabic, phone and desktop, Chromium, WebKit and Firefox) and capture proof - screenshots, accessibility snapshots, page errors and axe. Use to prove a site change in the real build, to compare a screenshot with the done picture, or to reproduce a reported site fault.
---

# Verify SBO

One driver, `sbo.mjs` beside this file, builds this checkout's site as the deploy does, serves it on your own port and opens it in a real browser. `MAP.md` says what each page answers, where to open it and which test proves it. The driver shows that the built site opens and leads where it should; the site's behaviour is proved in `site/tests/`, so put a new assertion there.

**Always open SBO through this driver.** It replaces every poster with a transparent picture, because TMDB's terms keep its content away from models, so films show their title cards. A plain browser loads the posters.

## Run it

Work in a worktree of your own: a checkout the timers run from is production.

```
# Node 24 and pnpm on the PATH
(cd site && pnpm install --frozen-lockfile)                       # once per checkout
S=.claude/skills/verify-sbo/sbo.mjs
node $S build                                                     # the first one draws every share card: minutes; then about one
node $S serve --port 4341                                         # a port of your own
node $S doctor --port 4341                                        # must say ok
node $S shot /en/ /ar/film/7-dogs/ --port 4341 --size 390x844
node $S journey --port 4341 --engine webkit --size 390x844        # walk.mjs: every page and state, both languages
node $S stop --port 4341
```

`node $S` alone prints every command and option.

- **Refusals.** `serve` refuses a port that anything holds. `shot`, `journey` and `stop` refuse a server that `serve` did not start from this checkout. `doctor` and `journey` refuse a build that is older than a file of `site/` or `data/`, or whose `site/dist` changed since; `shot` only says so.
- **Errors fail a run** (exit 1), each printed with its address: a script or console error, an answer of 400 or more, a request that got no answer, a request to any host but TMDB, and with `--axe` every axe finding. Loads that a page dropped because the reader moved on are left out.
- **Readers are on phones first.** Drive 390x844, then 1280x900, then WebKit on a phone and Firefox on a desktop. Arabic is its own address (`/ar/…`).
- **Evidence** goes to `evidence/verify/<today>/`, outside git: `<name>-<engine>-<view>.png` and `.aria.yml` (what a screen reader hears, with the address and the build's commit on top). A failed run also saves each open page as `…-failed<n>`. A pull request names the folder.

## States and journeys

`node $S states` lists each state of a page that `data/` holds today with an address that shows it: marks of each colour, missing weeks, one-week and long runs, the longest titles. The walk opens them all. When you find a state that broke a page, add it to `states()` in `walk.mjs`. It returns null for a state the reports do not hold, because `python3 check.py` runs it (step `verify-sbo`) before every publication.

For a path of your own, pass a file whose default export is `async ({ base, root, open, snap, absent, expect }) => { … }`:

- `open(options)` gives a Playwright page in a fresh browser that has seen the tour. Playwright's context options go over that: `{ storageState: { cookies: [], origins: [] } }` is a first visit, `{ locale: "ar-SA" }` an Arabic phone.
- `snap(page, label)` saves the page's state. `absent("/en/nowhere/")` expects a 404 there. `expect` is Playwright's.

Keep a one-off journey in your scratch folder. Extend `walk.mjs` when the site gains a page or a way between pages.

## The deployed site

`cd pipeline && uv run python -m sbo watch` compares it with this data and must end `all good`. This driver never opens it.
