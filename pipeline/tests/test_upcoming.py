"""Coming soon: which films the cinemas' lists give, and which of them are one film."""

import datetime as dt
import sqlite3

import pytest
from sbo import store, upcoming

TODAY = dt.date(2026, 12, 26)
READ = "2026-12-26T03:00:00Z"


@pytest.fixture
def cinemas(tmp_path):
    """The collector's store, with one row for each (chain, title, Arabic title, date, last read)."""

    def fill(*films: tuple[str, str, str | None, str, str]):
        path = tmp_path / "collector.sqlite"
        path.unlink(missing_ok=True)
        with sqlite3.connect(path) as db:
            db.execute(
                "CREATE TABLE film (chain, film_id, title, title_ar, rating, runtime, release_date, language, extra, "
                "first_seen, last_seen)"
            )
            for n, (chain, title, arabic, date, read) in enumerate(films):
                row = (chain, n, title, arabic, "18TBC", 100, date, None, "{}", read, read)
                db.execute(f"INSERT INTO film VALUES ({','.join('?' * 11)})", row)
        db.close()
        return path

    return fill


def test_a_film_is_coming_when_the_last_list_dates_it_after_today(cinemas):
    path = cinemas(
        ("muvi", "MAMSOUS (EGYPTIAN)", "ممسوس (المصرية)", "2027-01-07", READ),
        ("muvi", "OPEN ALREADY", None, "2026-12-26", READ),
        ("muvi", "TAKEN OFF THE LIST", None, "2027-02-01", "2026-12-20T03:00:00Z"),
        ("empire", "NO DATE", None, "Invalid date", READ),
        ("empire", "MAMSOUS - Arabic", "ممسوس - ارابيك", "2027-01-07", READ),
    )
    rows = upcoming.announced(TODAY, path)
    assert [(r["chain"], r["title"], r["title_ar"], r["language"], r["rating"]) for r in rows] == [
        ("muvi", "MAMSOUS", "ممسوس", "egyptian", None),
        ("empire", "MAMSOUS", "ممسوس", "arabic", None),
    ]
    assert len(upcoming.merged(rows)) == 1


def test_an_old_list_is_a_failure_and_the_films_known_stay(cinemas, box, monkeypatch):
    path = cinemas(("muvi", "A", None, "2027-01-07", "2026-12-01T03:00:00Z"))
    store.put("upcoming", dict(films=["known"]))
    with pytest.raises(RuntimeError, match="muvi: its list was last read 2026-12-01"):
        upcoming.announced(TODAY, path)
    assert store.data("upcoming") == dict(films=["known"])


@pytest.mark.parametrize(
    "a, b, same",
    [
        (("GOLMAAL 5", "2027-01-08"), ("GOOLMAAL 5", "2027-01-08"), True),
        (("BOOMAH", "2027-01-07"), ("BOOMAH", "2027-01-14"), True),
        (("SONIC THE HEDGEHOG 4", "2027-03-18"), ("SONIC THE HEDGEHOG 3", "2027-03-18"), False),
        (("RIVER", "2027-01-21"), ("RIVER", "2027-08-19"), False),
    ],
)
def test_two_chains_rows_are_one_film_when_title_number_and_date_agree(a, b, same):
    rows = [dict(chain=c, title=t, date=d) for c, (t, d) in zip(upcoming.CHAINS, (a, b), strict=True)]
    assert (len(upcoming.merged(rows)) == 1) is same


def test_a_namesake_from_another_year_gives_no_poster(monkeypatch):
    old = dict(id=1, title="River", original_title="River", release_date="2015-01-01")
    monkeypatch.setattr(upcoming, "tmdb", lambda path, *a, **q: dict(results=[old]))
    assert upcoming.on_tmdb([dict(title="RIVER", title_ar=None, date="2027-01-21")]) == {}


def test_capitals_become_a_title():
    assert upcoming.cased("COCOMELON: THE MOVIE") == "Cocomelon: The Movie"
    assert upcoming.cased("CHILDREN OF BLOOD AND BONE") == "Children of Blood and Bone"
