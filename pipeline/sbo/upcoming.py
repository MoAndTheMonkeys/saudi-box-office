"""Coming soon: the films Saudi cinemas announce, with the dates they give. Release dates are the one thing on the site
that does not come from the Commission's reports (docs/adr/0006).

An installation fills a small SQLite store from the cinemas' own public lists (`cinemas` in the settings). This step opens
it read-only and keeps the films three chains date, Muvi, VOX and Empire. TMDB adds a poster only when it holds a film of the
same title within a year of the date. No model takes part.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import difflib
import json
import os
import re
import sqlite3
from collections.abc import Iterable
from pathlib import Path

from . import settings, store
from .figures import another_number, is_arabic, norm_title, slugify
from .posters import ARAB, tmdb

CHAINS = ("muvi", "vox", "empire")  # the chains whose lists give dates
FRESH = 2  # days a TMDB answer is kept here: a film gains its poster late
LIST_HOURS = 25  # a list is read once a day; ticket reads touch single films in between
STALE_DAYS = 3  # a list not read for this long says nothing about what is coming
SAME_TITLE, SAME_DAYS = (
    0.85,
    21,
)  # two chains' films are one when the titles are this near and the dates this close
LANGUAGES = "arabic|egyptian|jordanian|lebanese|tamil|telugu|hindi|malayalam|kannada|punjabi|urdu|korean|japanese|indonesian|turkish|french|english|spanish|chinese|bengali|filipino|tagalog"
ARABIC = {"arabic", "egyptian", "jordanian", "lebanese"}
SMALL = {"a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to"}


def bare(title: str) -> tuple[str, str | None]:
    """A title without the language the chain adds, and that language: "MAMSOUS - Arabic", "KING (Hindi)"."""
    found = re.search(rf"\s*(?:-\s*({LANGUAGES})|\(\s*({LANGUAGES})\s*\))\s*$", title, re.I)
    if not found:
        return title.strip(), None
    return title[: found.start()].strip(), (found[1] or found[2]).lower()


def bare_arabic(title: str | None) -> str | None:
    """The Arabic title without the language in brackets or after a dash."""
    kept = re.sub(r"\s*(?:\([^)]*\)|[\u2013-]\s*\S+)\s*$", "", title or "").strip()
    return kept if is_arabic(kept) else None


def cased(title: str) -> str:
    """The chains print capitals: "THE THOMAS CROWN AFFAIR" is The Thomas Crown Affair."""
    if title != title.upper():
        return title
    words = title.lower().split()
    out = [
        w if n and w in SMALL and not words[n - 1].endswith(":") else w[:1].upper() + w[1:]
        for n, w in enumerate(words)
    ]
    return re.sub(r"-(\w)", lambda m: "-" + m[1].upper(), " ".join(out))


def announced(today: dt.date, path: Path) -> list[dict]:
    """Each chain's dated films from tomorrow on, off the last list it gave."""
    with contextlib.closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=20)) as db:
        db.row_factory = sqlite3.Row
        out = []
        for chain in CHAINS:
            last = db.execute(
                "SELECT max(last_seen) FROM film WHERE chain = ? AND release_date > ?", (chain, str(today))
            ).fetchone()[0]
            if not last or (today - dt.date.fromisoformat(last[:10])).days > STALE_DAYS:
                raise RuntimeError(f"{chain}: its list was last read {last or 'never'}")
            listed = dt.datetime.fromisoformat(last) - dt.timedelta(hours=LIST_HOURS)
            rows = db.execute(
                "SELECT * FROM film WHERE chain = ? AND last_seen >= ? AND release_date > ?",
                (chain, f"{listed:%Y-%m-%dT%H:%M:%SZ}", str(today)),
            )
            for row in rows:
                if not re.fullmatch(r"\d{4}-\d\d-\d\d", row["release_date"]):
                    continue  # "Invalid date"
                title, language = bare(row["title"])
                more = json.loads(row["extra"] or "{}")
                trailers = [more.get("trailerUrl")] + [
                    t.get("mt_link") for t in more.get("trailer_array") or []
                ]
                rating = (
                    None if re.search("TB?C", row["rating"] or "") else row["rating"] or None
                )  # "18TBC", "18TC"
                out.append(
                    dict(
                        chain=chain,
                        title=title,
                        title_ar=bare_arabic(row["title_ar"]),
                        language=language or (row["language"] or "").strip().lower() or None,
                        date=row["release_date"],
                        runtime=row["runtime"] or None,
                        rating=rating,
                        trailer=next((t for t in trailers if t and t.startswith("https://")), None),
                    )
                )
    return out


def one_film(a: dict, b: dict) -> bool:
    apart = abs((dt.date.fromisoformat(a["date"]) - dt.date.fromisoformat(b["date"])).days)
    if apart <= SAME_DAYS and a["title_ar"] and a["title_ar"] == b["title_ar"]:
        return True  # VOX spells فاطمة "Fatmia"
    near = difflib.SequenceMatcher(None, norm_title(a["title"]), norm_title(b["title"])).ratio()
    return apart <= SAME_DAYS and near >= SAME_TITLE and not another_number([a["title"]], b["title"])


def merged(rows: Iterable[dict]) -> list[list[dict]]:
    """The same film's rows from each chain, side by side."""
    films: list[list[dict]] = []
    for row in rows:
        home = next(
            (f for f in films if all(o["chain"] != row["chain"] for o in f) and one_film(f[0], row)), None
        )
        if home is None:
            films.append([row])
        else:
            home.append(row)
    return films


def on_tmdb(rows: list[dict]) -> dict:
    """What TMDB holds for the film: its poster and country. Only a film of the same title, released within a year of
    the cinemas' date, is taken; a remake or a namesake is not."""
    first = min(dt.date.fromisoformat(r["date"]) for r in rows)
    titles = [t for r in rows for t in (r["title"], r["title_ar"]) if t]
    keys = {norm_title(t) for t in titles}
    for title in dict.fromkeys(titles):
        for found in tmdb("/search/movie", FRESH, query=title, include_adult="false").get("results", [])[:8]:
            released = found.get("release_date") or ""
            same = keys & {norm_title(found["title"]), norm_title(found["original_title"])}
            if not same or not released or abs((dt.date.fromisoformat(released) - first).days) > 365:
                continue
            film = tmdb(f"/movie/{found['id']}", FRESH)
            country = (film.get("origin_country") or [None])[0]
            wanted = ("en", "ar") if country in ARAB else ("en",)
            posters = [
                p
                for p in tmdb(f"/movie/{found['id']}/images", FRESH).get("posters", [])
                if p["iso_639_1"] in wanted
            ]
            best = max(posters, key=lambda p: (p["vote_average"], p["vote_count"], p["width"]), default=None)
            return dict(
                tmdb=found["id"],
                country=country,
                title=found["title"],
                poster=f"https://image.tmdb.org/t/p/w342{best['file_path']}" if best else None,
            )
    return {}


def film_of(rows: list[dict]) -> dict:
    more = on_tmdb(rows) if os.environ.get("TMDB_KEY") else {}

    def first(name: str):
        return next((r[name] for r in rows if r[name]), None)

    title = more.get("title") if more and not is_arabic(more["title"]) else None
    if not title or norm_title(title) != norm_title(rows[0]["title"]):
        # VOX writes titles in small letters, so its capitals are the title's own: "BTS WORLD TOUR"
        title = rows[0]["title"] if rows[0]["chain"] == "vox" else cased(rows[0]["title"])
    return dict(
        id=slugify(title),
        title_latin=title,
        title_ar=first("title_ar"),
        language=first("language"),
        arabic=more.get("country") in ARAB or first("language") in ARABIC,
        runtime=first("runtime"),
        rating=first("rating"),
        trailer=first("trailer"),
        country=more.get("country"),
        poster=more.get("poster"),
        tmdb=more.get("tmdb"),
        dates={r["chain"]: r["date"] for r in rows},
    )


def run() -> int:
    today = dt.date.today()
    films = [
        film_of(rows) for rows in merged(announced(today, Path(settings.setting("cinemas")).expanduser()))
    ]
    films.sort(key=lambda f: (min(f["dates"].values()), -len(f["dates"]), f["id"]))
    if not films:
        raise RuntimeError("no cinema announces a film: the lists were not read right")
    store.put("upcoming", dict(checked=str(today), films=films))
    each = ", ".join(f"{sum(chain in f['dates'] for f in films)} on {chain}" for chain in CHAINS)
    print(f"coming soon: {len(films)} films ({each}), {sum(bool(f['poster']) for f in films)} with a poster")
    return 0
