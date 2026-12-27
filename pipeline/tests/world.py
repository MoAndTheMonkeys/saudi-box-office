"""Pretend reports, for every test that needs one: what a reader transcribes, and the sources of a whole run."""

import datetime as dt
from pathlib import Path
from typing import Any

from sbo import spend, store
from sbo.extractor import CROP_VERSION
from sbo.reconciler import reconcile
from sbo.transcription import complete

WEEK, NEXT = "2026-09-05", "2026-09-12"
CUT = "std-1"  # how every pretend image is cut
MONTHS = [
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "سبتمبر",
    "أكتوبر",
    "نوفمبر",
    "ديسمبر",
]
ORDINALS = ["الأول", "الثاني", "الثالث", "الرابع", "الخامس"]


def million(x) -> str:
    return x if isinstance(x, str) else f"{x:.1f} مليون"


def thousand(x) -> str:
    return x if isinstance(x, str) else f"{x:.1f} ألف"


def card(rank, title, week=1, rev=1.0, tix=20, cum=None, cum_tix=None, country="US", rating="PG") -> dict:
    """One film as printed: revenue in millions and tickets in thousands, or the printed text itself. Totals are the
    week's own figures unless given."""
    return dict(
        rank=rank,
        title=title,
        rating=rating,
        country=country,
        week_in_release=week,
        week_revenue=million(rev),
        week_tickets=thousand(tix),
        cum_revenue=million(rev if cum is None else cum),
        cum_tickets=thousand(tix if cum_tix is None else cum_tix),
        unsure=[],
    )


def read(end, *cards, label=None, dates=None, revenue=30.0, tickets=600, films="40", unsure=()) -> dict:
    """A raw read for the report week ending on `end`. Ranks not given are filled with quiet films."""
    e = dt.date.fromisoformat(end)
    s, mid = e - dt.timedelta(days=6), e - dt.timedelta(days=3)
    ours = f"{s.day} {MONTHS[s.month - 1]} - {e.day} {MONTHS[e.month - 1]} {e.year}"
    given = {c["rank"]: c for c in cards}
    return dict(
        header=dict(
            week_label=label or f"الأسبوع {ORDINALS[(mid.day - 1) // 7]} من {MONTHS[mid.month - 1]}",
            date_range=ours if dates is None else dates,
            revenue=million(revenue),
            tickets=thousand(tickets),
            films_screened=films,
            unsure=list(unsure),
        ),
        entries=[
            given.get(r) or card(r, f"Filler {end} {r}", rev=(11 - r) / 10, tix=(11 - r) * 2)
            for r in range(1, 11)
        ],
    )


def english(*cards) -> dict:
    """The English edition of WEEK."""
    return read(WEEK, *cards, label="First Week of September", dates="30 August - 5 September 2026")


def lost(rd: dict, rank: int) -> dict:
    """The read without the card its reader could not read."""
    return rd | dict(entries=[e for e in rd["entries"] if e["rank"] != rank])


def decided(kind: str, path: str, end: str = WEEK, **decision) -> dict:
    """data/decisions.json with one decision in it."""
    return {kind: {f"{end}/{path}": dict(reason="checked") | decision}}


class World:
    """Sources, reads and decisions, replayed the way the pipeline does: each run starts from the last run's files."""

    def __init__(self, *reads: dict) -> None:
        self.man: dict[str, dict] = {}
        self.reads: dict[tuple[str, str], dict] = {}
        self.audits: dict[str, dict] = {}
        self.decisions: dict[str, Any] = {}
        self.live: dict[str, dict] = {}
        self.registry: dict[str, dict] = {}
        self.corrections: list[dict] = []
        for rd in reads:
            self.source(rd)

    def source(self, a: dict, b: dict | None = None, day: int | None = None, audit: Any = True) -> str:
        """An image, first seen on this `day` of September 2026 (None: before the fetcher). `audit`: True for an
        independent reader that reads what reader A read, None for no audit, or the auditor's own transcription."""
        sha = f"{len(self.man) + 1:012x}" + "0" * 52
        fetched = day and f"2026-09-{day:02d}T05:23:00Z"
        self.man[sha] = dict(ext=".png", bytes=1, name=f"s{len(self.man)}.png", urls=[], pages=[])
        self.man[sha] |= dict(fetched_at=fetched, available=True, last_checked=None)
        for role, rd in (("a", a), ("b", b or a)):
            made = dict(source=sha, role=role, crop_version=CROP_VERSION, cut=CUT, read=rd)
            self.reads[sha, role] = made | dict(complete=complete(rd))
        if audit:
            self.audits[sha] = {"x": a if audit is True else audit}
        return sha[:12]

    def sha(self, sid: str) -> str:
        return next(s for s in self.man if s.startswith(sid))

    def go(self, *publish: str) -> tuple[dict, dict, dict]:
        until = dt.date(2026, 12, 31)
        reports, films, review, self.corrections = reconcile(
            self.man, self.reads, self.decisions, self.registry, self.live, until, publish, self.audits
        )
        self.live = {end: r for end, r in reports.items() if r["state"] == "published"}
        self.registry = films
        return reports, films, review

    def flags(self, *publish: str) -> list[tuple[str, str]]:
        """What a run leaves open: (kind, path)."""
        return [(o["kind"], o["path"]) for o in self.go(*publish)[2]["open"]]

    def kinds(self, *publish: str, end: str | None = None) -> list[str]:
        return sorted(o["kind"] for o in self.go(*publish)[2]["open"] if end in (None, o["report"]))

    def write(self, data: Path, **models: str) -> None:
        """The same as files. `models` names who made read a, read b and each audit."""
        models = dict(a="reader-a", b="reader-b", x="independent") | models
        store.save(data / "sources.json", self.man)
        for (sha, role), rec in self.reads.items():
            made = dict(model=models[role], served_by=models[role])
            store.save(data / "reads" / f"{sha[:12]}.{role}.json", rec | made)
        for sha, by in self.audits.items():
            for who, rd in by.items():
                rec = dict(source=sha, auditor=who, read=rd, model=models[who], cut=CUT)
                store.save(data / "audits" / f"{sha[:12]}.{who}.json", rec)
        store.save(data / "decisions.json", self.decisions)


def field(reports: dict, name: str = "week_revenue", end: str = WEEK, rank: int = 1) -> dict:
    return reports[end]["entries"][rank - 1][name]


def figure(value: float, precision: int = 100_000) -> dict:
    return dict(value=round(value * 1_000_000), precision=precision)


def spent_already(usd: float, day: dt.datetime) -> None:
    """The month's ledger holds one paid read of this cost."""
    paid = dict(at=f"{day:%Y-%m-%dT%H:%M:%SZ}", model="claude-opus-5-5", read="x", usd=usd)
    store.save(spend.ledger(day), [paid])
