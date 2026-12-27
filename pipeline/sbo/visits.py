"""What readers did on the site: the visits Cloudflare Web Analytics counted, and the actions the site's own worker
counted (site/src/worker.ts). Neither holds anything that identifies a reader. Cloudflare drops the actions after
three months, so each summary is kept in store/visits/, outside git."""

from __future__ import annotations

import datetime as dt
import json
import os
import re
import urllib.parse
import urllib.request
from collections import Counter
from collections.abc import Iterable

from . import store, watch
from .web import ask

API = "https://api.cloudflare.com/client/v4"
BY = dict(pages="requestPath", countries="countryName", devices="deviceType", came_from="refererHost")
MOST = 15  # rows kept of each list

# Anyone can send these counts any words, and an agent reads the summary. So a label is kept only when it is one that a
# page of ours sends or a page we have; the rest are counted together as "other".
CUT = 80  # characters of a detail that site/src/worker.ts keeps
PLACES = {"", "en", "ar", "coming", "compare", "faq", "film", "films", "saudi-films", "trends", "week"}
CHOICE = "[A-Za-z0-9_-]{1,20}"
FILMS, PAGE = "films", "page"
SAID = {
    "compare": FILMS,
    "compare-view": CHOICE,
    "download": r"(reports|entries|films)\.csv|sbo\.json|README\.txt",
    "filter": f"now|(year|country|rating) ({CHOICE})?",
    "language": "en|ar",
    "share": FILMS,
    "sort": CHOICE,
    "source": PAGE,
    "top10": CHOICE,
    "tour": r"finished|left at step \d+",
    "trailer": FILMS,
}
HOST = r"[a-z0-9.-]{1,60}"


def ours(shape: str, label: str, films: set[str]) -> str:
    """The label when it has the shape, else "other". A list of films cut short loses the film it was cut in."""
    if shape == FILMS:
        words = label.split(" ")
        known = [bool(re.fullmatch(r"[^/]+(/\d+)?", w)) and w.split("/")[0] in films for w in words]
        if len(label) == CUT and not known[-1]:
            words, known = words[:-1], known[:-1]
        return " ".join(words) if words and all(known) else "other"
    if shape == PAGE:
        parts = label.split("/")
        fits = all(p in PLACES or p in films or re.fullmatch(r"[\d-]{1,10}", p) for p in parts)
        return label if label.startswith("/") and fits else "other"
    return label if re.fullmatch(shape, label) else "other"


def told(counts: Iterable[tuple[str, int]], shape: str, films: set[str]) -> dict[str, int]:
    """{label: times}, the most frequent first."""
    out: Counter[str] = Counter()
    for label, times in counts:
        out[ours(shape, label, films) if label else "unknown"] += times
    return dict(out.most_common(MOST))


def cloudflare(path: str, body: bytes | None = None) -> dict:
    token = os.environ["CLOUDFLARE_API_TOKEN"]
    request = urllib.request.Request(API + path, data=body, headers={"Authorization": f"Bearer {token}"})
    status, answer = ask(request, tries=3, pause=2, timeout=40)
    found = json.loads(answer) if status == 200 else {}
    if status != 200 or found.get("errors"):
        raise RuntimeError(f"Cloudflare {path}: {status} {answer[:300].decode(errors='replace')}")
    return found


def visit_query(account: str, host: str, first: str, last: str) -> str:
    """Page views and visits in one question, once in all and once by each thing in BY."""
    where = f'{{requestHost: "{host}", date_geq: "{first}", date_leq: "{last}", bot: 0}}'
    parts = [
        f"total: rumPageloadEventsAdaptiveGroups(limit: 1, filter: {where}) {{ count sum {{ visits }} }}"
    ]
    parts += [
        f"{name}: rumPageloadEventsAdaptiveGroups(limit: {MOST}, filter: {where}, orderBy: [count_DESC]) "
        f"{{ count dimensions {{ {field} }} }}"
        for name, field in BY.items()
    ]
    return f'{{ viewer {{ accounts(filter: {{accountTag: "{account}"}}) {{ {" ".join(parts)} }} }} }}'


def visits(account: str, host: str, first: str, last: str, films: set[str]) -> dict:
    query = json.dumps(dict(query=visit_query(account, host, first, last))).encode()
    found = cloudflare("/graphql", query)["data"]["viewer"]["accounts"][0]
    total = (found["total"] or [dict(count=0, sum=dict(visits=0))])[0]
    # Cloudflare names the country and the device itself; the page and the referrer come from the sender
    shapes = {"pages": PAGE, "came_from": HOST}
    lists = {
        name: told(
            [(g["dimensions"][field], g["count"]) for g in found[name]], shapes.get(name, "(?s).*"), films
        )
        for name, field in BY.items()
    }
    return dict(page_views=total["count"], visits=total["sum"]["visits"]) | lists


def actions(account: str, days: int, films: set[str]) -> dict[str, dict[str, int]]:
    """{action: {its detail: times}}, the most frequent first. A dataset nothing was written to yet has no table."""
    sql = (
        "SELECT blob1 AS name, blob2 AS detail, SUM(_sample_interval) AS times FROM sbo_actions "
        f"WHERE timestamp > NOW() - INTERVAL '{days}' DAY GROUP BY name, detail ORDER BY times DESC LIMIT 200"
    )
    try:
        rows = cloudflare(f"/accounts/{account}/analytics_engine/sql", sql.encode())["data"]
    except RuntimeError as error:
        if "sbo_actions" not in str(error):
            raise
        rows = []
    names = [name for name in dict.fromkeys(row["name"] for row in rows) if name in SAID]
    return {
        name: told([(r["detail"], int(r["times"])) for r in rows if r["name"] == name], SAID[name], films)
        for name in names
    }


def run(days: int = 7) -> int:
    today = dt.datetime.now(dt.UTC).date()
    first, last = str(today - dt.timedelta(days=days - 1)), str(today)
    account = cloudflare("/accounts")["result"][0]["id"]
    host = urllib.parse.urlsplit(watch.launch()["address"]).hostname or ""
    films = store.data("films").keys() | {f["id"] for f in store.data("upcoming").get("films", [])}
    found = dict(first=first, last=last) | visits(account, host, first, last, films)
    found["actions"] = actions(account, days, films)
    store.save(store.STORE / "visits" / f"{last}.json", found)
    print(f"visits: {found['visits']} visits and {found['page_views']} page views, {first} to {last}")
    for name in (*BY, "actions"):
        for thing, times in found[name].items():
            print(f"  {name}: {thing} {json.dumps(times, ensure_ascii=False)}")
    return 0
