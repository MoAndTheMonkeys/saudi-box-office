"""Films and their runs across the reports, replayed oldest first, with the checks one week makes on the last.

A film gets its permanent id when it is first seen: the id the registry already holds for its title, else a slug of
its Latin title. An entry of a published report keeps the film and run it was published with. An identity question is
answered only by decisions["identity"], which may name the film.
"""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Iterable, Iterator

from .figures import is_arabic, norm_title, slugify
from .report import judge

# Soft band for "total = last week's total + this week" (docs/rules.md), set from the backfill on 7 Dec 2026:
# of 1,652 consecutive pairs, 389 miss the rounding tolerance, and 9 in 10 of those are totals revised upward (late
# tickets), by up to 16% on small totals. A total that falls is rare (40 pairs, 3 beyond 3%).
BAND = 0.03  # a total may fall this far before it is flagged
BAND_UP = 0.25  # and rise this far
SUMS = (("cum_revenue", "week_revenue"), ("cum_tickets", "week_tickets"))


def names_of(entry: dict) -> dict[str, str]:
    """The title each source prints on a card, or the spelling a reviewer chose over the reading it replaced."""
    t = entry["title"]
    return t["printed"] | ({t["chosen"]: t["set"]} if t["status"] == "reviewed" else {})


def keys_of(names: Iterable[str]) -> set[str]:
    return {norm_title(t) for t in names} - {""}


def residue(entry: dict, last: dict, total: str, week: str) -> tuple[int, int] | None:
    """How far a printed total is from last time's total plus this week, and what rounding alone allows."""
    c, w, before = entry[total], entry[week], last[total]
    if None in (c.get("value"), w.get("value"), before["value"]):
        return None
    allowed = c.get("precision", 1) + w.get("precision", 1) + before["precision"]
    return c["value"] - before["value"] - w["value"], allowed


def weeks_since(end: str, last: dict) -> int:
    return (dt.date.fromisoformat(end) - dt.date.fromisoformat(last["end"])).days // 7


def first_in(names: dict[str, str], keys: Iterable[str]) -> str | None:
    return next((names[k] for k in sorted(keys) if k in names), None)


class Register:
    def __init__(self, reports: dict[str, dict], decisions: dict, registry: dict, pinned: dict) -> None:
        self.reports, self.decisions, self.registry, self.pinned = reports, decisions, registry, pinned
        self.films: dict[str, dict] = {}
        self.newest: dict[str, str] = {}  # title key: the film that took it last
        self.named = decisions.get("titles", {})  # a reviewer's Latin title comes before any printed one
        self.latin: dict[str, str] = {}  # title key: the Latin title another edition prints on the same card
        for rep in reports.values():
            for e in rep["entries"]:
                names = names_of(e).values()
                if lat := next((t for t in names if not is_arabic(t)), None):
                    for t in names:
                        self.latin.setdefault(norm_title(t), lat)
        self.known: dict[str, list[str]] = {}  # two films can share a title (a remake): oldest first
        runs = {fid: f["runs"][0]["first"] if f.get("runs") else "" for fid, f in registry.items()}
        for fid in sorted(registry, key=lambda fid: (runs[fid], fid)):
            for k in registry[fid].get("keys", []):
                self.known.setdefault(k, []).append(fid)
        self.unnamed = max(
            (int(m[1]) for fid in registry if (m := re.fullmatch(r"film-(\d+)", fid))), default=0
        )

    def latin_title(self, keys: Iterable[str], names: Iterable[str]) -> str | None:
        printed = next((t for t in names if not is_arabic(t)), None)
        return first_in(self.named, keys) or printed or first_in(self.latin, keys)

    def new_film(self, names: dict[str, str]) -> str:
        keys = keys_of(names.values())
        fid = next((i for k in sorted(keys) for i in self.known.get(k, []) if i not in self.films), None)
        if fid is None:
            base = slugify(self.latin_title(keys, names.values()) or "")
            if not base:
                self.unnamed += 1
                base = f"film-{self.unnamed}"
            fid, n = base, 1
            while fid in self.films or fid in self.registry:
                n += 1
                fid = f"{base}-{n}"
        return self.open(fid)

    def open(self, fid: str) -> str:
        self.films[fid] = dict(id=fid, aliases=[], keys=set(), runs={})
        return fid

    def last(self, fid: str, run: int | None = None) -> dict:
        """The film's latest entry, or the latest of one run."""
        runs = self.films[fid]["runs"]
        return runs[run or next(reversed(runs))][-1]

    def renamed(self, end: str, e: dict, names: list[str], here: set[str], new: str) -> str | None:
        """The question a film new to us raises when it continues one: a changed title would make it two films."""
        weeks = e["weeks_in_release"].get("value")
        week_before = str(dt.date.fromisoformat(end) - dt.timedelta(days=7))
        if not weeks or weeks == 1 or week_before not in self.reports:
            return None
        like = []
        for fid, f in self.films.items():
            if fid == new or fid in here or not f["runs"]:
                continue
            last = self.last(fid)
            off = residue(e, last, *SUMS[0])
            followed = last["end"] == week_before and last["weeks"] == weeks - 1
            if followed and off and abs(off[0]) <= off[1] + BAND * e["cum_revenue"]["value"]:
                like.append(fid)
        if not like:
            return None
        now = e["country"].get("value")
        flags = sorted({self.last(fid)["country"] for fid in like} - {now})
        return (
            f"{names} starts at week {weeks}, and its total continues {like} from last week"
            + (f" (printed flag then: {flags}, now: {now})" if flags else "")
            + ". The same film under a new title?"
        )

    def identify(self, end: str, e: dict, here: set[str]) -> tuple[str, bool, str | None]:
        """(film, whether a new run starts, the question a person must answer) for an entry not yet published."""
        titles = names_of(e)
        names, d = sorted(titles.values()), self.decisions.get("identity", {}).get(f"{end}/{e['rank']}", {})
        if named := d.get("film"):
            if named in self.films:
                return named, d["choice"] == "new_run", None
            ask = f"the review names the film '{named}', which no earlier report holds"
            return self.new_film(titles), True, ask
        found = sorted({self.newest[k] for k in keys_of(names) if k in self.newest})
        if d.get("choice") == "new_film":
            return self.new_film(titles), True, None
        if len(found) > 1:
            ask = f"the printed titles {names} belong to more than one known film: {found}. Which film is it?"
            return self.new_film(titles), True, ask
        if not found:
            fid = self.new_film(titles)
            return fid, True, None if d else self.renamed(end, e, names, here, fid)
        (fid,) = found
        if d.get("choice") == "new_run":
            return fid, True, None
        last, weeks = self.last(fid), e["weeks_in_release"].get("value")
        back = (
            None not in (weeks, last["weeks"])
            and last["weeks"] + weeks_since(end, last) != weeks <= last["weeks"]
        )
        if back and d.get("choice") != "existing":
            # the counter went back: a re-release, a remake or a slip. Held apart until a person says which.
            then = f"{names}: week {last['weeks']} on {last['end']}, then week {weeks}"
            return fid, True, f"{then}. Same run, a new run (re-release) or a new film?"
        return fid, False, None

    def against(self, end: str, e: dict, last: dict, counted: bool) -> Iterator[tuple[str, str, str, bool]]:
        """(rule, field, message, only worth a note) for an entry that continues a run."""
        k = weeks_since(end, last)
        weeks, country = e["weeks_in_release"].get("value"), e["country"].get("value")
        if counted and None not in (weeks, last["weeks"]) and last["weeks"] < weeks != last["weeks"] + k:
            said = f"week {last['weeks']} on {last['end']}, then week {weeks} after {k} report week(s)"
            yield "week_counter", "weeks_in_release", said, False
        for total, week in SUMS:
            if not (sums := residue(e, last, total, week)):
                continue
            (off, allowed), c = sums, e[total]["value"]
            said = f"{last[total]['value']} on {last['end']} plus {e[week]['value']} this week, printed total {c}"
            if k == 1 and abs(off) > allowed:
                yield "cum_band", total, f"{said} (off by {off})", -BAND * c <= off <= BAND_UP * c
            elif k > 1 and off < -allowed:
                yield "cum_fell", total, f"{said} (off by {off})", False
        if last["country"] and country and last["country"] != country:
            said = f"printed {country}; it was {last['country']} on {last['end']}"
            yield "country_changed", "country", said, True

    def add(self, end: str, e: dict, here: set[str]) -> None:
        """Give an entry its film and run, and file what does not follow from the week before."""
        checks, row = self.reports[end]["checks"], f"entries/{e['rank']}"
        d = self.decisions.get("identity", {}).get(f"{end}/{e['rank']}", {})
        run, ask = None, None
        if pin := self.pinned.get(f"{end}/{e['rank']}"):  # whatever a replay would now conclude
            fid, run = pin[0], int(pin[1].rsplit("/", 1)[1])
            if fid not in self.films:
                self.open(fid)
            fresh = run not in self.films[fid]["runs"]
        else:
            fid, fresh, ask = self.identify(end, e, here)
        if ask:
            checks.append(judge(self.decisions, end, "identity", row, ask))
        film = self.films[fid]
        runs, weeks = film["runs"], e["weeks_in_release"].get("value")
        if not fresh:
            counted = bool(pin) or not d.get("film")
            for rule, k, said, soft in self.against(end, e, self.last(fid, run), counted):
                checks.append(judge(self.decisions, end, rule, f"{row}/{k}", said, soft))
        else:
            run = run or max(runs, default=0) + 1
            if weeks and weeks > 1 and not runs:
                e["first_reported_week"] = weeks
            runs[run] = []
        run = run or next(reversed(runs))
        kept = {k: dict(value=e[k].get("value"), precision=e[k].get("precision", 1)) for k, _ in SUMS}
        runs[run].append(dict(end=end, weeks=weeks, country=e["country"].get("value")) | kept)
        for t in names_of(e).values():
            if t not in film["aliases"]:
                film["aliases"].append(t)
        for k in keys_of(names_of(e).values()) - film["keys"]:
            film["keys"].add(k)
            self.newest[k] = fid
        e["film_id"], e["run_id"] = fid, f"{fid}/{run}"

    def written(self) -> dict[str, dict]:
        """data/films.json."""
        out = {}
        for fid, f in self.films.items():
            countries = [x["country"] for run in f["runs"].values() for x in run if x["country"]]
            out[fid] = dict(
                id=fid,
                title_ar=next((t for t in f["aliases"] if is_arabic(t)), None),
                title_latin=self.latin_title(f["keys"], f["aliases"]),
                aliases=sorted(f["aliases"]),
                keys=sorted(f["keys"]),
                country=countries[-1] if countries else None,
                countries=sorted(set(countries)),
                runs=[
                    dict(id=f"{fid}/{n}", first=x[0]["end"], last=x[-1]["end"], weeks=[w["end"] for w in x])
                    for n, x in sorted(f["runs"].items())
                ],
            )
        return out


def assign(reports: dict[str, dict], decisions: dict, registry: dict, pinned: dict) -> dict[str, dict]:
    """Give every entry its film and run, oldest report first, and return the films. `pinned` holds the film and run
    of each published entry."""
    register = Register(reports, decisions, registry, pinned)
    for end in sorted(reports):
        entries = reports[end]["entries"]
        keys = {k for e in entries for k in keys_of(names_of(e).values())}
        here = {register.newest[k] for k in keys if k in register.newest}
        for e in entries:
            register.add(end, e, here)
    return register.written()
