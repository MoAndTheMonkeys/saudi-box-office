"""PosterFinder: one poster per film, the first that fits of three sources.

The poster printed in the Commission's report is the reference. A sharper copy is taken from elCinema's Saudi chart
for the same week, else from TMDB (English files; Arabic files only for films from Arabic-speaking countries), and
only when its artwork fits the printed one. Otherwise the printed poster itself is shown. Nothing is edited,
translated or generated: the only operations are cutting the printed poster out of the report and resizing.

Plain arithmetic decides; no model sees any poster (TMDB's terms forbid sending its content to one). The fit rules
were set by trial (below).

Poster files go to site/public/posters/ (not in git); data/posters.json holds only addresses, sizes and credits.
"""

from __future__ import annotations

import datetime as dt
import difflib
import functools
import html
import io
import json
import os
import re
import shutil
import time
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

from . import store
from .figures import another_number, clean, norm_title
from .layout import LAYOUTS, Posters, geometry
from .web import BROWSER, ask

CACHE = store.STORE / "posters"
OUT = store.ROOT / "site" / "public" / "posters"
TMDB_CACHE_DAYS = 150  # TMDB's terms allow six months of caching: any run fetches an older answer again
ARAB = {
    *("SA", "AE", "KW", "BH", "QA", "OM", "YE", "IQ", "JO", "LB", "SY", "PS"),
    *("EG", "SD", "LY", "TN", "DZ", "MA"),
}
SITE_WIDTH = 480  # the largest box on the site is 240 px wide
SMALL_WIDTH = 184  # the lists show a poster under 100 px wide; TMDB's own small size is w185
# In a trial the best fit between two unrelated posters was 0.65. The backfill then showed six unrelated elCinema
# posters fitting between 0.58 and 0.68 (7 Dec 2026), so the picture alone decides only from ELC_SURE up; below that,
# elCinema's own title for the work must name the film as well.
ELC_MIN, ELC_LEAD, ELC_SURE, TMDB_MIN = 0.55, 0.15, 0.75, 0.70
ELC_TITLES: dict[str, set[str]] = {}  # work id: the titles elCinema's charts print for it, as pages are read


def sig(im: Image.Image, side=0.0, top=0.0) -> np.ndarray:
    """A small, brightness-normalised picture of the middle of a poster: the same artwork gives the same signature."""
    w, h = im.size
    box = (w * (0.06 + side), h * (0.04 + top), w * (0.94 - side), h * 0.90)
    small = im.crop((round(box[0]), round(box[1]), round(box[2]), round(box[3])))
    a = np.asarray(small.resize((24, 36), Image.Resampling.BOX), dtype=np.float32)
    a = a - a.mean(axis=(0, 1), keepdims=True)
    return a / (np.linalg.norm(a) + 1e-6)


def fit(a: np.ndarray, poster: Image.Image) -> float:
    """1.0 for identical artwork, about 0 for unrelated; the candidate is tried at a few trims."""
    return max(
        float((a * sig(poster, side, top)).sum()) for side in (0.0, 0.025, 0.05) for top in (0.0, 0.02)
    )


def picture(source: Path | bytes) -> Image.Image | None:
    try:
        return Image.open(io.BytesIO(source) if isinstance(source, bytes) else source).convert("RGB")
    except OSError:
        return None


def saved(im: Image.Image, path: Path, quality: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, quality=quality)


def get(url: str, headers: dict[str, str] | None = None) -> bytes:
    """The body, or nothing when the address gives none: a missing picture never stops the run."""
    request = urllib.request.Request(url, headers=headers or {})
    try:
        status, body = ask(request, tries=4, pause=3, timeout=40, again=(429,))
    except RuntimeError:
        return b""
    return body if status == 200 else b""


def cached(name: str, fetch: Callable[[], bytes], max_days: float = float("inf")) -> bytes:
    """The cached answer, or a new one fetched and kept. A file older than max_days is fetched again and never
    served, also when the new call fails. An empty answer is a failure today, not a fact to keep."""
    f = CACHE / name
    if f.exists() and f.stat().st_size and time.time() - f.stat().st_mtime < max_days * 86400:
        return f.read_bytes()
    if data := fetch():
        store.write(f, data)
    else:
        f.unlink(missing_ok=True)
    return data


@functools.cache
def measured(path: Path) -> tuple[int, str, Posters] | None:
    """An image's width, its layout and where that prints its posters, when somebody has measured them."""
    try:
        with Image.open(path) as im:
            name = geometry(im)
            spot = LAYOUTS[name].posters
            return (im.width, name, spot) if spot else None
    except (OSError, ValueError):
        return None


def cut_name(sha: str, layout: str, lang: str, rank: int) -> str:
    """What a printed poster was cut from, and with which boxes: a layout measured again gives another name."""
    boxes = store.sha256(repr(LAYOUTS[layout].posters).encode())[:6]
    return f"{sha[:12]}-{layout}-{boxes}-{lang}-{rank}"


def badly_cut(poster: dict, man: dict) -> bool:
    """Was a poster on the site cut from a report with other boxes than its image is cut with today?"""
    if poster["source"] != "printed" or "cut" not in poster:  # a person's own choice names no cut
        return False
    sid, _, _, lang, rank = poster["cut"].split("-")
    for sha in (s for s in man if s.startswith(sid)):
        if known := measured(store.image_path(sha, man[sha])):
            return cut_name(sha, known[1], lang, int(rank)) != poster["cut"]
    return False


def printed(appearances: list[dict], man: dict) -> tuple[Image.Image, float, str] | None:
    """The film's poster cut from the widest report image it appears in whose layout has its posters measured, the
    share of its height that the report's rating plate covers at the bottom, and the cut's name."""
    best: tuple[int, str, Posters, Path, dict] | None = None
    for a in appearances:
        path = store.image_path(a["sha"], man[a["sha"]])
        if (known := measured(path)) and (best is None or known[0] > best[0]):
            best = (*known, path, a)
    if best is None:
        return None
    _, name, spot, path, a = best
    # named by the card it was cut from: a film's id can still change before launch
    cut = cut_name(a["sha"], name, a["lang"], a["rank"])
    f = CACHE / "printed" / f"{cut}.jpg"
    if not f.exists():
        with Image.open(path) as whole:
            im = whole.convert("RGB")
        row, col = divmod(a["rank"] - 1, 5)
        if a["lang"] == "ar":  # the Arabic edition runs right to left: rank 1 is the rightmost card
            col = 4 - col
        (top, bottom), centre = (im.height * y for y in spot.rows[row]), im.width * spot.centres[col]
        half = (bottom - top) / spot.shape / 2
        box = (round(centre - half), round(top), round(centre + half), round(bottom))
        saved(im.crop(box), f, 90)
    ref = picture(f)
    return (ref, spot.plate, cut) if ref else None


# elCinema (non-commercial reuse with credit). It is asked slowly.


def elc_page(name: str, url: str) -> str:
    def fetch() -> bytes:
        time.sleep(1.5)
        return get(url, BROWSER)

    return cached(f"elcinema/{name}.html", fetch).decode("utf-8", "ignore")


def elc_chart(year: int, week: int) -> tuple[dict[str, str], dict[str, str]]:
    """elCinema's Saudi chart for that week: ({work id: the title it prints}, {work id: its poster's address})."""
    page = elc_page(f"chart-{year}-{week}", f"https://elcinema.com/boxoffice/SA/?year={year}&week={week}")
    titles = {
        wid: html.unescape(t).strip()
        for wid, t in re.findall(r'<a href="/work/(\d+)/?">([^<]+)</a>\s*</h3>', page)
    }
    images: dict[str, str] = {}
    for wid, img in re.findall(r'href="/work/(\d+)/?"[^>]*>\s*<img[^>]+(?:data-src|src)="([^"]+)"', page):
        images.setdefault(wid, re.sub(r"/_\d+x\d+_", "/", img))
    return titles, images


def chart_weeks(end: str) -> list[tuple[int, int]]:
    """The elCinema charts that can be this report week's. elCinema prints a week number and no dates, and the number
    ran one ahead of strftime's %U in 2026: so its neighbours are tried, across the turn of the year too."""
    d = dt.date.fromisoformat(end)
    year, u = d.year, int(d.strftime("%U"))
    out = []
    for week in (u + 1, u, u - 1):
        if week < 1:
            out += [(year - 1, 53), (year - 1, 52)]
        elif week > 52:
            out += [(year, week)] * (week == 53) + [(year + 1, week - 52)]
        else:
            out.append((year, week))
    return list(dict.fromkeys(out))


def elc_file(wid: str) -> Path:
    return CACHE / "elcinema" / f"work-{wid}.jpg"


def elc_poster(wid: str, url: str) -> Image.Image | None:
    f = elc_file(wid)
    if not f.exists():
        time.sleep(1.0)
        im = picture(get(url, BROWSER))
        if im is None:
            return None
        im.thumbnail((1000, 1600))  # resized only
        saved(im, f, 88)
    return picture(f)


def names_film(wid: str, film: dict) -> bool:
    """Does a title elCinema prints for this work name the film? The same title, one inside the other
    ("اللحظات اللذيذة" in "فاصل من اللحظات اللذيذة") or nearly the same letters, and no other number:
    "Mortal Kombat 2" names "Mortal Kombat II", and so does a title that leaves the number out, but
    "Mortal Kombat III" and "Mortal Kombat 3" name other films of the series."""

    def near(n: str, k: str) -> bool:
        inside = (n in k or k in n) and min(len(n), len(k)) >= 5
        return n == k or inside or difflib.SequenceMatcher(None, n, k).ratio() >= 0.85

    titles = (t for t in ELC_TITLES.get(wid, ()) if not another_number(film.get("aliases", []), t))
    return any(near(n, k) for n in map(norm_title, titles) if n for k in film.get("keys", []))


# TMDB (links to its own image sizes, unmodified)


def tmdb(path: str, days: float = TMDB_CACHE_DAYS, /, **q: str) -> dict:
    name = re.sub(r"[^A-Za-z0-9]+", "_", path + "_" + urllib.parse.urlencode(sorted(q.items())))[:180]

    def fetch() -> bytes:
        query = urllib.parse.urlencode(q | {"api_key": os.environ["TMDB_KEY"]})
        return get(f"https://api.themoviedb.org/3{path}?{query}")

    return json.loads(cached(f"tmdb-api/{name}.json", fetch, days) or b"{}")


def tmdb_thumb(file_path: str) -> Image.Image | None:
    url = f"https://image.tmdb.org/t/p/w185{file_path}"
    return picture(cached("tmdb-thumb/" + file_path.strip("/"), lambda: get(url), TMDB_CACHE_DAYS))


def tmdb_files(film: dict, year: int) -> list[dict]:
    """The posters of the films TMDB finds by title: plain search, nothing guessed."""
    cands: list[int] = []
    for title in dict.fromkeys(clean(t) for t in (film.get("title_latin"), film.get("title_ar")) if t):
        for q in ({"year": str(year)}, {"year": str(year - 1)}, {}):
            found = tmdb("/search/movie", query=title, include_adult="false", **q).get("results", [])
            cands += [r["id"] for r in found[:5] if r["id"] not in cands]
            if len(cands) >= 5:
                break
    langs = ("en", "ar") if film.get("country") in ARAB else ("en",)
    posters = (p for mid in cands[:8] for p in tmdb(f"/movie/{mid}/images").get("posters", []))
    return [p for p in posters if p.get("iso_639_1") in langs][:240]


def shown(film: dict, im: Image.Image, quality: int, source: str, credit: str, **more) -> dict:
    """Keep a poster for the site, and its record."""
    saved(im, OUT / f"{film['id']}.jpg", quality)
    url = f"/posters/{film['id']}.jpg"
    return dict(source=source, url=url, width=im.width, height=im.height, credit=credit) | more


def find(
    film: dict,
    ref: Image.Image,
    appearances: list[dict],
    charts: dict[str, dict[str, str]],
    plate: float = 0.0,
    cut: str = "",
) -> dict:
    """The poster to show for a film whose printed one is `ref`. `charts` holds each week's works on elCinema.
    The printed one is shown without the `plate` share at its foot, where the report's rating plate covers it."""
    wanted = sig(ref)
    fits: dict[str, float] = {}
    for end in sorted({a["end"] for a in appearances}):
        for w, url in charts[end].items():
            if w not in fits and (im := elc_poster(w, url)) is not None:
                fits[w] = fit(wanted, im)
    ranked = sorted(((score, w) for w, score in fits.items()), key=lambda x: -x[0])
    if ranked:
        score, wid = ranked[0]
        lead = score - (ranked[1][0] if len(ranked) > 1 else 0)
        if score >= ELC_MIN and lead >= ELC_LEAD and (score >= ELC_SURE or names_film(wid, film)):
            im = Image.open(elc_file(wid)).convert("RGB")
            im.thumbnail((SITE_WIDTH, SITE_WIDTH * 2))  # resized only
            page = f"https://elcinema.com/work/{wid}/"
            return shown(film, im, 86, "elcinema", "elCinema.com", page=page, fit=round(score, 3))
    if os.environ.get("TMDB_KEY"):
        files = [p["file_path"] for p in tmdb_files(film, int(appearances[0]["end"][:4]))]
        with ThreadPoolExecutor(8) as ex:
            thumbs = list(ex.map(tmdb_thumb, files))
        scores = [(fit(wanted, t), f) for t, f in zip(thumbs, files, strict=True) if t is not None]
        score, file = max(scores, key=lambda x: x[0], default=(0.0, ""))
        if score >= TMDB_MIN:
            url = f"https://image.tmdb.org/t/p/w342{file}"
            return dict(source="tmdb", url=url, width=342, height=513, credit="TMDB", fit=round(score, 3))
    bare = ref.crop((0, 0, ref.width, round(ref.height * (1 - plate))))
    return shown(film, bare, 90, "printed", "Saudi Film Commission weekly report", cut=cut)


def chart_of(end: str, wanted: list[np.ndarray]) -> dict[str, str]:
    """The works on the report week's chart, found by evidence: of the numbers it can have, the one whose posters fit
    the most of the week's films."""
    best: tuple[int, dict[str, str]] = (0, {})
    for year, week in chart_weeks(end):
        titles, works = elc_chart(year, week)
        for wid, t in titles.items():
            ELC_TITLES.setdefault(wid, set()).add(t)

        def on_chart(s: np.ndarray, works: dict[str, str] = works) -> bool:
            return any(
                (im := elc_poster(w, u)) is not None and fit(s, im) >= ELC_MIN for w, u in works.items()
            )

        hits = sum(map(on_chart, wanted))
        if hits > best[0]:
            best = (hits, works)
    return best[1]


def run(only: list[str] | None = None, refresh: bool = False) -> int:
    man, films = store.manifest(), store.data("films")
    shown = {k: v for k, v in store.data("posters").items() if k in films}  # a film's id can be gone
    have = dict(shown)
    if refresh:  # look again: for the films named, or for every film
        have = {k: v for k, v in have.items() if only and k not in only}
        # every TMDB answer is fetched again, so none is older than this refresh (TMDB's six months)
        for kind in () if only else ("tmdb-api", "tmdb-thumb"):
            shutil.rmtree(CACHE / kind, ignore_errors=True)
    seen: dict[str, list[dict]] = {}
    in_week: dict[str, list[str]] = {}
    for end, rep in store.reports().items():
        in_week[end] = [e["film_id"] for e in rep.get("entries", [])]
        for s in rep["sources"]:
            for e in rep.get("entries", []):
                card = dict(end=end, rank=e["rank"], sha=s["sha256"], lang=s["lang"])
                seen.setdefault(e["film_id"], []).append(card)

    def lacks(fid: str) -> bool:
        if fid not in have or badly_cut(have[fid], man):
            return True
        return have[fid]["source"] != "tmdb" and not (OUT / f"{fid}.jpg").exists()

    manual = store.data("decisions").get("posters", {})  # a person's override or hide always wins
    wanted = [fid for fid in films if fid in seen and fid not in manual and (not only or fid in only)]
    todo = [fid for fid in wanted if lacks(fid)]
    refs = {fid: cut for fid in todo if (cut := printed(seen[fid], man)) is not None}
    sigs = {fid: sig(im) for fid, (im, _, _) in refs.items()}
    charts = {
        end: chart_of(end, [sigs[k] for k in in_week[end] if k in sigs])
        for end in sorted({a["end"] for fid in todo for a in seen[fid]})
    }
    today = dt.date.today().isoformat()
    for fid, m in manual.items():
        if m.get("hide"):
            have.pop(fid, None)
        elif fid in films:
            have[fid] = dict(m, found=have.get(fid, {}).get("found", today))
    for n, fid in enumerate(todo, 1):
        have.pop(fid, None)
        if fid not in refs and fid in shown and not badly_cut(shown[fid], man):
            have[fid] = shown[fid]  # looked for again, and its report image cannot be opened now
        elif (
            fid in refs
        ):  # else every image it is in has a layout with no posters measured: it gets a title card
            ref, plate, name = refs[fid]
            have[fid] = dict(find(films[fid], ref, seen[fid], charts, plate, name), found=today)
        if n % 10 == 0 or n == len(todo):
            store.put("posters", have)
            print(f"{n}/{len(todo)} films", flush=True)
    store.put("posters", have)
    drop_unused(have)
    by = Counter(have.get(fid, {}).get("source", "title card") for fid in films)
    print(f"films {len(films)}: {dict(by)}; small copies made now: {small_copies()}")
    return 0


def drop_unused(have: dict) -> None:
    """Delete each stored poster that no film shows: its film is hidden or gone, or TMDB now serves its poster."""
    ours = {fid for fid, p in have.items() if p["source"] != "tmdb"}
    for f in [*OUT.glob("*.jpg"), *(OUT / "s").glob("*.jpg")]:
        if f.stem not in ours:
            f.unlink()


def small_copies() -> int:
    """A small copy of each stored poster for the lists (site/public/posters/s/): resized only, like the large one."""
    made, small = 0, OUT / "s"
    small.mkdir(parents=True, exist_ok=True)
    for f in sorted(OUT.glob("*.jpg")):
        dest = small / f.name
        if dest.exists() and dest.stat().st_mtime >= f.stat().st_mtime:
            continue
        im = Image.open(f).convert("RGB")
        im.thumbnail((SMALL_WIDTH, SMALL_WIDTH * 2))
        im.save(dest, quality=82, optimize=True)
        made += 1
    for d in small.glob("*.jpg"):  # its poster was hidden, or replaced by a TMDB link
        if not (OUT / d.name).exists():
            d.unlink()
    return made
