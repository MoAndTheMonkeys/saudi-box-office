"""Which poster a film is shown with, and the TMDB cache, where TMDB's terms allow six months of
caching. Nothing reaches elCinema or TMDB: every poster is a blank picture, with the fit the test sets."""

import os
import time
from dataclasses import replace

import numpy as np
import pytest
from design import STD, WIDE, colour, report
from PIL import Image
from sbo import posters, store
from sbo.figures import norm_title

MOMENTS = "اللحظات اللذيذة"
INSIDE = "فاصل من اللحظات اللذيذة"
FILM = dict(id="the-film", title_ar=MOMENTS, keys=[norm_title(MOMENTS)])
END = "2026-09-05"
WEEK = dict(end=END, rank=1, sha="ab" * 32, lang="ar")


@pytest.fixture
def cache(monkeypatch, box):
    monkeypatch.setattr(posters, "CACHE", box / "cache")
    monkeypatch.setattr(posters, "OUT", box / "out")
    monkeypatch.setenv("TMDB_KEY", "x")
    return box / "cache"


@pytest.mark.parametrize(
    "days, answer, given",
    [(1, None, {"old": 1}), (200, b'{"new": 1}', {"new": 1}), (200, b"", {})],
    ids=["fresh", "past the six months", "past them and the new call fails"],
)
def test_a_tmdb_answer_is_served_from_the_cache_only_inside_its_limit(
    cache, monkeypatch, days, answer, given
):
    def ask(body):
        monkeypatch.setattr(
            posters, "get", lambda *a: body if body is not None else pytest.fail("it was called")
        )
        return posters.tmdb("/search/movie", query="Film", year="2026")

    assert ask(b'{"old": 1}') == {"old": 1}
    (f,) = (cache / "tmdb-api").iterdir()
    os.utime(f, (then := time.time() - days * 86400, then))
    assert ask(answer) == given and f.exists() is bool(given)


def test_a_full_refresh_forgets_every_tmdb_answer(cache):
    """So none outlives the date set after it. elCinema's terms set no such limit."""
    kinds = ("tmdb-api", "tmdb-thumb", "elcinema")
    for kind in kinds:
        store.write(cache / kind / "kept", b"cached")
    posters.run(only=["one-film"], refresh=True)  # looking again at named films keeps the rest's answers
    assert [(cache / kind).exists() for kind in kinds] == [True, True, True]
    posters.run(refresh=True)
    assert [(cache / kind).exists() for kind in kinds] == [False, False, True]


@pytest.mark.parametrize(
    "fits, title, shown",
    [
        ({"77": 0.80, "78": 0.30}, None, "elcinema"),  # the picture alone decides from ELC_SURE up
        ({"77": 0.70, "78": 0.30}, None, "printed"),  # below it, elCinema's title must name the film as well
        ({"77": 0.70, "78": 0.30}, INSIDE, "elcinema"),
        ({"77": 0.80, "78": 0.70}, MOMENTS, "printed"),  # no clear lead over the next work
        ({"77": 0.50}, MOMENTS, "printed"),  # below ELC_MIN
    ],
)
def test_an_elcinema_poster_is_shown_only_when_its_fit_or_its_title_makes_it_the_film(
    cache, monkeypatch, fits, title, shown
):
    monkeypatch.delenv("TMDB_KEY")
    for wid in fits:
        posters.saved(Image.new("RGB", (100, 150)), posters.elc_file(wid), 90)
    monkeypatch.setattr(posters, "elc_poster", lambda wid, url: wid)
    monkeypatch.setattr(posters, "fit", lambda ref, wid: fits[wid])
    monkeypatch.setattr(posters, "ELC_TITLES", {"77": {title}} if title else {})
    charts = {END: {wid: f"poster-{wid}.jpg" for wid in fits}}
    got = posters.find(FILM, Image.new("RGB", (60, 90)), [WEEK], charts)
    page = "https://elcinema.com/work/77/" if shown == "elcinema" else None
    assert (got["source"], got.get("page")) == (shown, page)
    assert (posters.OUT / "the-film.jpg").exists() and got["url"] == "/posters/the-film.jpg"


@pytest.mark.parametrize("columns, plate", [(STD, 0.0), (WIDE, 0.07)], ids=["std", "wide2026"])
@pytest.mark.parametrize("lang, rank", [("ar", 1), ("ar", 5), ("ar", 6), ("en", 5), ("en", 10)])
def test_a_poster_is_cut_where_its_reports_design_prints_it(cache, columns, plate, lang, rank):
    """Cut where an older design has its posters, a new film's poster in an outer column came out as half a poster
    beside half a card's frame, and that was the picture the site showed."""
    store.write(store.IMAGES / f"{'cd' * 32}.png", report(columns, lang))
    card = dict(end=END, rank=rank, sha="cd" * 32, lang=lang)
    ref, covered, _ = posters.printed([card], {"cd" * 32: dict(ext=".png")}) or pytest.fail(
        "no poster was cut"
    )
    middle = ref.crop(
        (round(ref.width * 0.1), round(ref.height * 0.1), round(ref.width * 0.9), round(ref.height * 0.9))
    )
    assert np.abs(np.asarray(middle, dtype=int) - colour(rank)).max() <= 4 and covered == plate


def test_a_printed_poster_is_cut_again_when_its_design_is_measured_again(cache, monkeypatch):
    """Teaching the cutter the new design left the half posters it had cut before on the site."""
    man = {"cd" * 32: dict(ext=".png")}
    store.write(store.IMAGES / f"{'cd' * 32}.png", report(WIDE, "ar"))
    _, _, cut = posters.printed([dict(end=END, rank=1, sha="cd" * 32, lang="ar")], man) or pytest.fail(
        "no cut"
    )
    assert not posters.badly_cut(dict(source="printed", cut=cut), man)
    assert posters.badly_cut(dict(source="printed", cut=cut.replace("wide2026", "std")), man)
    wide = posters.LAYOUTS["wide2026"]
    assert wide.posters
    moved = replace(wide, posters=replace(wide.posters, shape=1.4))
    monkeypatch.setitem(posters.LAYOUTS, "wide2026", moved)
    posters.measured.cache_clear()
    assert posters.badly_cut(dict(source="printed", cut=cut), man)


def test_a_printed_poster_is_shown_without_the_foot_that_the_rating_plate_covers(cache, monkeypatch):
    monkeypatch.delenv("TMDB_KEY")
    got = posters.find(FILM, Image.new("RGB", (60, 100)), [WEEK], {END: {}}, plate=0.07)
    assert (got["source"], got["width"], got["height"]) == ("printed", 60, 93)


@pytest.mark.parametrize(
    "printed, elcinema, named",
    [
        (MOMENTS, MOMENTS, True),
        ("ولاد رزق 3", "ولاد رزق ٣", True),  # the same title in Eastern Arabic digits
        (MOMENTS, INSIDE, True),
        ("Mortal Kombat", "Mortal Kombat II", True),
        ("Mortal Kombat", "Mortal Kombat III", True),
        # nearly the same letters: the same number written another way, or a number only one of them carries
        ("Mortal Kombat II", "Mortal Kombat 2", True),
        ("Mortal Combat", "Mortal Kombat 2", True),
        # nearly the same letters, or one inside the other, and another number: another film of the series
        ("Mortal Kombat II", "Mortal Kombat 3", False),
        ("Bad Boys 2", "Bad Boys 4", False),
        ("ولاد رزق 2", "ولاد رزق ٣", False),
        ("Mortal Kombat II", "Mortal Kombat III", False),
        ("Rocky V", "Rocky VI", False),
        ("Bad Boys 2", "Bad Boys 20", False),
        ("Bad Boys 2", "Bad Boys 2019", False),  # a year is a number of its own
        ("شباب البومب 1", "شباب البومب 13", False),
        ("نجمة", "نجمة الصباح", False),  # four letters inside another title name nothing
        (MOMENTS, "شباب البومب", False),
    ],
)
def test_a_title_names_the_film_when_it_is_the_same_or_near_and_carries_no_other_number(
    monkeypatch, printed, elcinema, named
):
    monkeypatch.setattr(posters, "ELC_TITLES", {"77": {elcinema}})
    assert posters.names_film("77", dict(keys=[norm_title(printed)], aliases=[printed])) is named


@pytest.mark.parametrize(
    "end, weeks",
    [
        ("2026-08-01", [(2026, 31), (2026, 30), (2026, 29)]),
        ("2026-01-03", [(2026, 1), (2025, 53), (2025, 52)]),
        ("2026-12-31", [(2026, 53), (2027, 1), (2026, 52), (2026, 51)]),
    ],
)
def test_a_weeks_charts_cross_the_turn_of_the_year(end, weeks):
    assert posters.chart_weeks(end) == weeks


def test_a_stored_poster_no_film_shows_any_more_is_deleted_with_its_small_copy(cache):
    for name in ("shown", "s/shown", "served", "s/served", "gone"):
        store.write(posters.OUT / f"{name}.jpg", b"")
    posters.drop_unused(dict(shown=dict(source="printed"), served=dict(source="tmdb")))
    left = sorted(str(f.relative_to(posters.OUT)) for f in posters.OUT.rglob("*.jpg"))
    assert left == ["s/shown.jpg", "shown.jpg"]


def test_a_refresh_keeps_a_poster_when_the_report_image_cannot_be_opened(cache, monkeypatch):
    kept = dict(source="elcinema", url="/posters/x.jpg")
    week = dict(entries=[dict(film_id="x", rank=1)], sources=[dict(sha256="cd" * 32, lang="ar")])
    monkeypatch.setattr(store, "manifest", lambda: {"cd" * 32: dict(ext=".png")})
    monkeypatch.setattr(store, "reports", lambda: {END: week})
    monkeypatch.setattr(posters, "printed", lambda *_: None)
    store.put("films", dict(x={}))
    store.put("posters", dict(x=kept))
    posters.OUT.mkdir()
    Image.new("RGB", (60, 90)).save(posters.OUT / "x.jpg")
    posters.run(refresh=True)
    assert store.data("posters") == dict(x=kept) and (posters.OUT / "x.jpg").exists()
