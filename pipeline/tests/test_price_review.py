"""A source check, an unusual ratio and a contradiction are different evidence: a price that is low and
plausible is reviewed inside, anything that contradicts it keeps the public mark."""

import pytest
from sbo import decide, store
from world import NEXT, WEEK, World, card, decided, read

LATER = "2026-09-19"
WEEKS_PRICE, TOTALS_PRICE = (
    f"{NEXT}/price_week/entries/1/week_revenue",
    f"{NEXT}/price_total/entries/1/cum_revenue",
)
BOTH = {"price_week", "price_total"}
PUBLIC = ["Both figures match the report.", "الرقمان يطابقان التقرير."]


def low(tickets: float = 45, revenue: float | str = 1.0, unsure: str = "", **more) -> dict:
    """The film opens at 1.0 million SAR; at 45 thousand tickets that is 22 SAR a ticket, in a market of 30."""
    rd = read(NEXT, card(1, "Feature", 1, revenue, tickets, **more), revenue=18.0, tickets=600)
    (rd["header"] if unsure == "revenue" else rd["entries"][0])["unsure"] = [unsure] if unsure else []
    return rd


def marks(w: World, *publish: str, end: str = NEXT) -> tuple[set[str], set[str]]:
    """(the public price marks, those under review inside) on this week."""
    review = w.go(*publish)[2]
    inside = {o["kind"] for o in review.get("price_review", []) if o["report"] == end}
    return {o["kind"] for o in review["open"] if o["report"] == end}, inside


def test_a_low_but_plausible_price_is_reviewed_inside_on_both_halves():
    w = World(low())
    assert marks(w, NEXT) == (set(), BOTH) == marks(w)
    review = w.go()[2]
    assert w.live and all(x["market_sar"] == 30 for x in review["price_review"])


SAME_WEEK: dict[str, tuple[list[dict], dict | bool, set[str]]] = {  # the reads, the audit, the public marks
    "a price in range": ([low(30)], True, set()),
    "an extreme price": ([low(100)], True, BOTH),
    "an extreme price the other way": ([low(2.5)], True, BOTH),
    "no audit": ([low()], False, BOTH),
    "an auditor who reads another figure": ([low()], low(44), {"audit", *BOTH}),
    "an auditor unsure of the tickets": ([low()], low(unsure="week_tickets"), BOTH),
    "an auditor unsure of the market": ([low()], low(unsure="revenue"), BOTH),
    "readings of two precisions": ([low(80, "1,000,000"), low(80)], True, BOTH),
    "a total whose price conflicts": ([low(cum_tix=200)], True, BOTH),
    "an opening total with other sales in it": ([low(25, cum_tix=45)], True, {"price_total"}),
}


@pytest.mark.parametrize("case", SAME_WEEK)
def test_evidence_in_the_same_week_that_keeps_a_price_public(case):
    reads, audit, public = SAME_WEEK[case]
    w = World()
    w.source(reads[0], reads[-1], audit=audit)
    assert marks(w) == (public, set())


def test_a_week_counter_that_conflicts_keeps_a_low_price_public():
    w = World(read(WEEK, card(1, "Feature")), read(NEXT, card(1, "Feature", 4, 1.0, 45, 2.0, 65)))
    shown, inside = marks(w)
    assert {"week_counter", "price_week"} <= shown and not inside


@pytest.fixture
def approved() -> World:
    """The low opening week, published, both halves of its price accepted."""
    w = World()
    w.source(low(), day=13)
    checks = w.go(NEXT)[0][NEXT]["checks"]
    w.decisions = {"checks": {}}
    for c in checks:
        entry = decided("checks", f"{c['rule']}/{c['path']}", NEXT, evidence=c["evidence"], public=PUBLIC)
        w.decisions["checks"] |= entry["checks"]
    assert [c["status"] for c in w.go()[0][NEXT]["checks"]] == ["accepted", "accepted"]
    return w


@pytest.mark.parametrize("week, total", [(2, 4.0), (5, 2.0)])
def test_the_films_next_week_can_contradict_an_accepted_price(approved, week, total):
    approved.source(read(LATER, card(1, "Feature", week, 1.0, 45, total, 90)))
    assert marks(approved)[0] == BOTH


@pytest.mark.parametrize(
    "name", ["title", "week_in_release", "title_ar", "week", "week in release", "tickets"]
)
def test_an_auditor_unsure_of_the_film_or_its_week_reopens_an_accepted_price(approved, name):
    approved.audits[next(iter(approved.man))]["x"] = low(unsure=name)
    assert marks(approved)[0] >= BOTH


def test_an_unsettled_reset_reopens_the_run_before_it_on_every_replay(approved):
    approved.source(read(LATER, card(1, "Feature")))
    for _ in range(2):
        assert marks(approved, LATER)[0] == BOTH and "identity" in marks(approved, end=LATER)[0]
    approved.decisions |= decided("identity", "1", LATER, choice="new_run")
    assert not marks(approved)[0]


@pytest.mark.parametrize("replaced", [True, False])
def test_a_price_is_checked_on_the_published_figures_after_their_source_changes(replaced):
    w = World()
    w.source(low(), day=13)
    w.go(NEXT)
    if replaced:
        w.source(low(20), day=14)
    else:
        w.man.clear()
    reports = w.go()[0]
    assert reports[NEXT]["entries"][0]["week_tickets"]["value"] == 45_000
    shown, inside = marks(w)
    assert {"correction", "price_week"} <= shown and not inside


def test_accepting_a_price_needs_both_public_explanations_and_reopens_with_its_context(box):
    w = World(low())
    w.write(store.DATA)

    def accept(reason: str = "checked", public: list[str] | None = PUBLIC) -> dict:
        return decide.accept(WEEKS_PRICE, reason, "agent", NEXT, public)

    for reason, public in ("checked", None), ("checked", ["Seen", " "]), (" ", PUBLIC):
        with pytest.raises(SystemExit, match="public"):
            accept(reason, public)
    d = accept()
    w.decisions = {"checks": {WEEKS_PRICE: d | dict(public=["English only"])}}
    assert marks(w)[1] == BOTH
    w.decisions = store.data("decisions")
    assert marks(w)[1] == {"price_total"}
    for rec in w.reads.values():
        rec["read"]["header"]["revenue"] = "19.0 مليون"
    assert marks(w)[1] == BOTH
    World(low(2.5)).write(store.DATA)  # an extreme price is not theirs to accept
    with pytest.raises(SystemExit, match="Investigate public conflicts"):
        accept()
