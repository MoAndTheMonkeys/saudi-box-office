"""One transcription of a report image: its fields, what each printed text means, and when it is whole.

A field's path is its name in the report file: `revenue`, or `entries/<rank>/<name>` for a card.
"""

import re
from collections.abc import Callable, Iterator

from .figures import norm_title, parse_figure

FIGS = ("week_revenue", "week_tickets", "cum_revenue", "cum_tickets")
HEAD = ("revenue", "tickets", "films_screened")
CARD = ("title", "weeks_in_release", "country", "rating", *FIGS)
DATES = ("week_label", "date_range")
READ_AS = {"weeks_in_release": "week_in_release"}  # a read names the week counter in the singular
RATINGS = {"G", "PG", "PG12", "PG13", "PG15", "R12", "R15", "R18"}

# A converter gives (the key two readings must share, what the report stores), or None when the text says nothing.
Converted = tuple[object, dict] | None


def figure(text) -> Converted:
    p = parse_figure(text)
    return p and (p[0], dict(value=p[0], precision=p[1]))


def count(text) -> Converted:
    p = parse_figure(text)
    return (p[0], dict(value=p[0])) if p and p[1] == 1 else None


def rating(text) -> Converted:
    s = re.sub(r"[\s\-+]", "", str(text)).upper()
    # no rating printed is not unreadable
    return (s, dict(value=s or None)) if s in RATINGS or not s else None


def country(text) -> Converted:
    s = str(text).strip().upper()
    return (s, dict(value=s)) if re.fullmatch(r"[A-Z]{2}", s) else None


def title(text) -> Converted:
    s = " ".join(str(text).split())
    return (norm_title(s), dict(value=s)) if norm_title(s) else None


def title_words(text) -> Converted:
    """A title's words in any order: "X مراتي" and "مراتي X" are one card, whose print does not say which comes first."""
    words = sorted(filter(None, map(norm_title, str(text).split())))
    return (" ".join(words), {}) if words else None


CONVERT: dict[str, Callable[[object], Converted]] = {
    **dict.fromkeys((*HEAD, *FIGS), figure),
    "films_screened": count,
    "weeks_in_release": count,
    "title": title,
    "country": country,
    "rating": rating,
}


def means(mark: str, name: str) -> bool:
    """Does a reader's unsure mark name this field of a card? Readers name one loosely ("week"), so a stem matches."""
    return bool(mark) and any(n in mark or mark in n for n in {name, READ_AS.get(name, name)})


def printed(read: dict) -> Iterator[tuple[str, str, bool]]:
    """(path, printed text, the reader marked it unsure) for every field."""
    head = read["header"]
    for k in HEAD:
        yield k, str(head[k]), k in head.get("unsure", [])
    for card in sorted(read["entries"], key=lambda c: c["rank"]):
        for k in CARD:
            yield (
                f"entries/{card['rank']}/{k}",
                str(card[READ_AS.get(k, k)]),
                any(means(u, k) for u in card.get("unsure", [])),
            )


def unmatched_doubts(read: dict) -> Iterator[tuple[str, str]]:
    """(path of the header or card, mark) for each doubt that names no field we know ("flag", "total")."""
    for u in read["header"].get("unsure", []):
        if u not in HEAD + DATES:
            yield "header", u
    for card in read["entries"]:
        for u in card.get("unsure", []):
            if u and not any(means(u, k) for k in CARD):
                yield f"entries/{card['rank']}", u


def complete(read) -> bool:
    """The minimum evidence, for the readers, the audit intake and every replay: a whole header and ten whole cards."""

    def words(row, *names):
        return all(isinstance(row.get(k), str) and row[k].strip() for k in names)

    def numbers(row, *names):
        return all(isinstance(row.get(k), (str, int)) and parse_figure(row[k]) is not None for k in names)

    if not isinstance(read, dict):
        return False
    head, cards = read.get("header"), read.get("entries")
    return (
        isinstance(head, dict)
        and words(head, *DATES)
        and numbers(head, *HEAD)
        and isinstance(cards, list)
        and all(
            isinstance(c, dict)
            and type(c.get("rank")) is int
            and words(c, "title", "country")
            and isinstance(c.get("rating"), str)
            and numbers(c, "week_in_release", *FIGS)
            for c in cards
        )
        and sorted(c["rank"] for c in cards) == list(range(1, 11))
    )
