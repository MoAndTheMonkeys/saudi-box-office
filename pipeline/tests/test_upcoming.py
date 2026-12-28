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
        ("vox", "Mamsous", "ممسوس", "2027-01-07", READ),
        ("empire", "MAMSOUS - Arabic", "ممسوس - ارابيك", "2027-01-07", READ),
    )
    rows = upcoming.announced(TODAY, path)
    assert [(r["chain"], r["title"], r["title_ar"], r["language"], r["rating"]) for r in rows] == [
        ("muvi", "MAMSOUS", "ممسوس", "egyptian", None),
        ("vox", "Mamsous", "ممسوس", None, None),
        ("empire", "MAMSOUS", "ممسوس", "arabic", None),
    ]
    assert len(upcoming.merged(rows)) == 1


def test_a_ticket_read_after_midnight_does_not_empty_the_list(cinemas):
    path = cinemas(
        ("empire", "READ WITH THE LIST", None, "2027-01-07", "2026-12-25T03:00:14Z"),
        ("empire", "ON SALE, READ SINCE", None, "2026-12-31", "2026-12-26T00:04:02Z"),
        ("muvi", "A", None, "2027-01-07", READ),
        ("vox", "Fatmia", None, "2027-01-07", READ),
    )
    titles = [r["title"] for r in upcoming.announced(TODAY, path) if r["chain"] == "empire"]
    assert titles == ["READ WITH THE LIST", "ON SALE, READ SINCE"]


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
    rows = [dict(chain=c, title=t, title_ar=None, date=d) for c, (t, d) in (("muvi", a), ("empire", b))]
    assert (len(upcoming.merged(rows)) == 1) is same


def test_an_arabic_title_joins_two_latin_spellings():
    muvi = dict(chain="muvi", title="FATIMA", title_ar="فاطمة", date="2027-01-07")
    vox = dict(chain="vox", title="Fatmia", title_ar="فاطمة", date="2027-01-07")
    assert upcoming.merged([muvi, vox]) == [[muvi, vox]]


def test_a_namesake_from_another_year_gives_no_poster(monkeypatch):
    old = dict(id=1, title="River", original_title="River", release_date="2015-01-01")
    monkeypatch.setattr(upcoming, "tmdb", lambda path, *a, **q: dict(results=[old]))
    assert upcoming.on_tmdb([dict(title="RIVER", title_ar=None, date="2027-01-21")]) == {}


def test_capitals_become_a_title():
    assert upcoming.cased("COCOMELON: THE MOVIE") == "Cocomelon: The Movie"
    assert upcoming.cased("CHILDREN OF BLOOD AND BONE") == "Children of Blood and Bone"


def test_voxs_capitals_are_the_titles_own(monkeypatch):
    monkeypatch.delenv("TMDB_KEY", raising=False)
    told = dict.fromkeys(("title_ar", "language", "runtime", "rating", "trailer"))
    row = dict(told, chain="vox", title="BTS WORLD TOUR: LIVE VIEWING", date="2026-12-29")
    assert upcoming.film_of([row])["title_latin"] == "BTS WORLD TOUR: LIVE VIEWING"
    assert upcoming.film_of([row | dict(chain="muvi")])["title_latin"] == "Bts World Tour: Live Viewing"
