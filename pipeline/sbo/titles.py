"""Latin titles for films the Commission prints only in Arabic, from elCinema's English page of the same film.

A film's address is a slug of its Latin title and is permanent once the film is published, so an Arabic-only film
needs one before then. The film is found on elCinema in one of two ways: the work whose poster already matched the
printed one (data/posters.json), or the entry of elCinema's Saudi chart for one of the film's own weeks that carries
the same Arabic title. Nothing is guessed: a film found neither way keeps its numbered address until a reviewer names
it. The titles go to decisions["titles"], where the Reconciler reads them, with where each came from.
"""

from __future__ import annotations

import datetime as dt
import html
import re

from . import store
from .figures import another_number, is_arabic, norm_title
from .posters import chart_weeks, elc_chart, elc_page


def latin_title(wid: str) -> str | None:
    page = elc_page(f"en-work-{wid}", f"https://elcinema.com/en/work/{wid}/")
    m = re.search(r'<h1[^>]*>.*?<span class="left" dir="ltr">\s*([^<]+?)\s*</span>', page, re.S)
    t = html.unescape(m[1]).strip() if m else ""
    return t if re.search(r"[A-Za-z]", t) and not is_arabic(t) else None


def work_of(film: dict, poster: dict) -> tuple[str, str] | None:
    """(the film's elCinema work, how it was found), or None when nothing names it for certain."""
    same, holds = set(), set()  # the works whose chart title is the film's, or holds it or is held by it
    for end in sorted({w for r in film["runs"] for w in r["weeks"]}):
        for year, week in chart_weeks(end):
            for wid, t in elc_chart(year, week)[0].items():
                n = norm_title(t)
                if not n or another_number(film["aliases"], t):
                    continue
                if n in film["keys"]:
                    same.add(wid)
                elif any((n in k or k in n) and min(len(n), len(k)) >= 5 for k in film["keys"]):
                    holds.add(wid)
    if len(same) == 1:
        return same.pop(), "the same Arabic title on elCinema's Saudi chart in one of the film's weeks"
    if poster.get("source") == "elcinema" and (m := re.search(r"/work/(\d+)", poster.get("page", ""))):
        return m[1], "the work whose poster matches the printed one"
    if not same and len(holds) == 1:
        return holds.pop(), (
            "the one title on elCinema's Saudi chart in the film's weeks that holds the printed title, or is held by it"
        )
    return None


def run() -> int:
    today = str(dt.date.today())
    films, posters, decisions = store.data("films"), store.data("posters"), store.data("decisions")
    titles, notes = decisions.setdefault("titles", {}), decisions.setdefault("title_sources", {})
    renamed, missing = [], 0
    for fid, f in sorted(films.items()):
        if f.get("title_latin") or any(k in titles for k in f["keys"]):
            continue
        wid, how = work_of(f, posters.get(fid, {})) or (None, None)
        lat = latin_title(wid) if wid else None
        if not lat:
            missing += 1
            print(f"no Latin title: {fid} {f.get('title_ar')}" + (f" (work {wid} has none)" if wid else ""))
            continue
        note = dict(source=f"https://elcinema.com/en/work/{wid}/", found_by=how, date=today)
        titles |= dict.fromkeys(f["keys"], lat)
        notes |= dict.fromkeys(f["keys"], note)
        renamed.append(fid)
        print(f"{fid} {f.get('title_ar')} -> {lat}")
    store.put("decisions", decisions)
    # a film no published report holds may still take its address from the new title: it leaves the register, and the
    # next reconcile names it
    published = [r for r in store.reports().values() if r.get("state") == "published"]
    live = {e["film_id"] for r in published for e in r.get("entries", [])}
    freed = [fid for fid in renamed if re.fullmatch(r"film-\d+", fid) and fid not in live]
    if freed:
        for name, records in ("films", films), ("posters", posters):
            store.put(name, {k: v for k, v in records.items() if k not in freed})
        print(
            f"{len(freed)} unpublished film(s) will take a new address on the next reconcile; run posters after it"
        )
    print(f"Latin titles: {len(renamed)} found now, {missing} films still without one")
    return 0
