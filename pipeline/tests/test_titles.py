"""Latin titles for films the Commission prints only in Arabic. A film's address is a slug of its Latin title and is
permanent once published, so a title is taken only from the one elCinema work that names the film. Nothing reaches
elCinema: the test fills its pages."""

import pytest
from sbo import store, titles
from sbo.figures import norm_title

END = "2026-09-05"
MOMENTS, INSIDE = "اللحظات اللذيذة", "فاصل من اللحظات اللذيذة"
STAR = "نجمة الصباح"
LATIN = {  # each work's title on elCinema's English page
    "77": "A Break of Delicious Moments",
    "78": "Delicious Moments 2",
    "79": "Delicious Moments",
    "80": "Morning Star",
    "81": "Mortal Kombat III",
    "82": "Bad Boys 2",
    "83": "Welad Rizk 3: El Qadia",
}


def look(monkeypatch, films: dict[str, str], chart: dict[str, str], poster: dict, published=()) -> dict:
    """`sbo titles` with these films, {id: printed title}, in the week END and this chart, {work: Arabic title}, for
    every week: the decisions it leaves."""
    monkeypatch.setattr(titles, "elc_chart", lambda year, week: (chart, {}))
    monkeypatch.setattr(titles, "latin_title", LATIN.get)
    held = {
        fid: dict(
            id=fid, title_ar=t, title_latin=None, aliases=[t], keys=[norm_title(t)], runs=[dict(weeks=[END])]
        )
        for fid, t in films.items()
    }
    store.put("films", held)
    store.put("posters", dict.fromkeys(films, poster))
    entries = [dict(film_id=fid) for fid in published]
    store.put(f"reports/{END}", dict(state="published", entries=entries))
    assert titles.run() == 0
    return store.data("decisions")


@pytest.mark.parametrize(
    "printed, chart, work",
    [
        (MOMENTS, {"77": INSIDE}, "77"),  # the printed title inside the one on the chart
        (MOMENTS, {"77": INSIDE, "78": "اللحظات اللذيذة 2"}, None),  # two works hold it: neither is taken
        (MOMENTS, {"77": INSIDE, "79": MOMENTS}, "79"),  # the same title comes before one that holds it
        ("نجمة", {"80": STAR}, None),  # four letters inside another title name nothing
        # one title inside the other and another number: another film of the series
        ("مورتال كومبات II", {"81": "مورتال كومبات III"}, None),
        ("باد بويز 20", {"82": "باد بويز 2"}, None),
        # a title that leaves the number out, or carries the same one, still names the film
        ("ولاد رزق", {"83": "ولاد رزق 3: القاضية"}, "83"),
        ("ولاد رزق 3", {"83": "ولاد رزق ٣: القاضية"}, "83"),
    ],
)
def test_a_film_takes_the_latin_title_of_the_one_chart_work_that_names_it(
    monkeypatch, box, printed, chart, work
):
    found = look(monkeypatch, {"film-3": printed}, chart, dict(source="printed"))
    assert found["titles"] == ({norm_title(printed): LATIN[work]} if work else {})


@pytest.mark.parametrize("chart", [{}, {"77": INSIDE}], ids=["nothing named", "before a title that holds it"])
def test_a_film_takes_the_latin_title_of_the_work_whose_poster_matched_the_printed_one(
    monkeypatch, box, chart
):
    matched = dict(source="elcinema", page="https://elcinema.com/work/79/")
    found = look(monkeypatch, {"film-3": MOMENTS}, chart, matched)
    assert found["titles"] == {norm_title(MOMENTS): LATIN["79"]}
    (note,) = found["title_sources"].values()
    assert note["found_by"] == "the work whose poster matches the printed one"
    assert note["source"] == "https://elcinema.com/en/work/79/"


def test_a_published_film_keeps_its_numbered_address_and_an_unpublished_one_is_freed_to_take_its_title(
    monkeypatch, box
):
    films = {"film-3": MOMENTS, "film-4": STAR}
    found = look(
        monkeypatch, films, {"79": MOMENTS, "80": STAR}, dict(source="printed"), published=["film-3"]
    )
    assert found["titles"] == {norm_title(MOMENTS): LATIN["79"], norm_title(STAR): LATIN["80"]}
    # film-4 leaves the register, so the next reconcile names it from its title
    assert list(store.data("films")) == list(store.data("posters")) == ["film-3"]
