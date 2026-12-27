"""`sbo decide` between two runs of `sbo reconcile`, on files, as step 4 of the runbook does it."""

import pytest
from sbo import decide, reconciler, store
from world import WEEK, World, card, english, field, figure, read

FIGURE, COUNTER = "entries/1/week_revenue", "entries/1/weeks_in_release"
BIG = card(1, "Big", 2, 4.4, 88, 9.0, 180)
SEEN = ("--reason", "the card prints it", "--public", "Seen on the card.", "كما في البطاقة.")


@pytest.fixture
def w(box):
    return World()


def replay(w: World | None = None, **options) -> tuple[dict, list[tuple[str, str]]]:
    """The week's report on file after `sbo reconcile`, and what it leaves open."""
    if w:
        w.decisions = store.data("decisions")
        w.write(store.DATA)
    assert reconciler.run(**options) == 0
    return store.reports(), [(o["kind"], o["path"]) for o in store.data("review")["open"]]


def set_figure(value: str, reason: str = "checked", path: str = FIGURE, **more) -> dict:
    return decide.set_field(f"{WEEK}/{path}", value, reason, "agent", "2026-09-10", **more)


def correct(value: float) -> None:
    entry = dict(new=figure(value), date="2026-09-10", reason="the Commission revised it")
    store.put("decisions", store.data("decisions") | {"corrections": {f"{WEEK}/{FIGURE}": entry}})


def test_a_doubt_a_later_edition_raises_on_a_published_figure_is_settled_with_decide_set(w, sbo):
    w.source(read(WEEK, BIG), day=7)
    assert replay(w, publish=WEEK)[1] == []
    w.source(english(BIG | dict(week_revenue="4.1M")), day=10)
    reports, flags = replay(w)
    assert (field(reports)["value"], flags) == (4_400_000, [("value", FIGURE)])
    assert sbo("decide", "set", f"{WEEK}/{FIGURE}", "4.4 مليون", *SEEN)[0] == 0
    reports, flags = replay()
    f = field(reports)
    assert (f["status"], f["value"], flags) == ("reviewed", 4_400_000, [])
    assert (reports[WEEK]["state"], f["note"]) == ("published", "the card prints it")


def test_a_revision_set_with_decide_set_replaces_the_published_figure_only_through_a_correction(w):
    """The Commission revises the card to 4.6 million: reader A reads it so, reader B and the auditor read 4.8."""
    w.source(read(WEEK, BIG), day=7)
    replay(w, publish=WEEK)
    a, b = (read(WEEK, BIG | dict(week_revenue=f"{x} مليون")) for x in (4.6, 4.8))
    new = w.source(a, b, day=9, audit=b)
    assert replay(w)[1] == [("value", FIGURE), ("audit", FIGURE)]
    set_figure("4.6 مليون")
    decide.accept(f"{WEEK}/audit/{FIGURE}", "checked", "agent", "2026-09-10")
    reports, flags = replay()
    assert (field(reports)["value"], flags) == (4_400_000, [("correction", FIGURE)])
    correct(4.6)
    reports, flags = replay()
    f = field(reports)
    assert (f["value"], f["chosen"], f["status"], flags) == (4_600_000, new, "reviewed", [])
    assert [(c["rule"], c["status"]) for c in reports[WEEK]["checks"]] == [("audit", "accepted")]
    (log,) = store.data("corrections")
    assert (log["path"], log["old"]["value"], log["new"]["value"]) == (FIGURE, 4_400_000, 4_600_000)


def test_decide_set_puts_right_a_unit_a_revision_misprints_on_a_published_figure(w):
    w.source(read(WEEK, BIG), day=7)
    replay(w, publish=WEEK)
    w.source(read(WEEK, BIG | dict(week_revenue="4.4 ألف")), day=9)
    reports, flags = replay(w)
    assert field(reports)["value"] == 4_400_000 and {kind for kind, _ in flags} == {
        "correction",
        "price_week",
        "rank_order",
    }
    set_figure("4.4 مليون", "88 thousand tickets at 50 SAR make 4.4 million. Printed: 4.4 ألف")
    reports, flags = replay()
    assert (field(reports)["status"], field(reports)["value"], flags) == ("reviewed", 4_400_000, [])


def test_a_decision_stands_until_the_evidence_it_was_made_on_changes(w):
    sid = w.source(
        read(WEEK, card(1, "Big", 2, 4.4, 88, 9.0, 180)), read(WEEK, BIG | dict(week_revenue="4.7M"))
    )
    replay(w)
    set_figure("4.4 مليون")
    assert field(replay()[0])["status"] == "reviewed"
    w.reads[w.sha(sid), "b"]["read"] = read(WEEK, BIG | dict(week_revenue="4.9M"))
    f = field(replay(w)[0])
    assert (f["status"], f["note"]) == ("flagged", "the review was made on other evidence")


def test_accept_needs_an_open_check_and_a_public_explanation(w, sbo):
    w.source(read(WEEK, card(5, "Fifth", 1, 5.0, 100)))
    replay(w)
    key = f"{WEEK}/rank_order/entries/{{}}/week_revenue"
    with pytest.raises(SystemExit, match="no open check"):
        decide.accept(key.format(4), "checked", "agent", "2026-09-08")
    with pytest.raises(SystemExit, match="must be completed"):
        decide.accept(f"{WEEK}/missing_read/x", "checked", "agent", "2026-09-08")
    code, _, err = sbo("decide", "accept", key.format(5), "--reason", "printed that way")
    assert code == 2 and "--public EN AR" in err and not store.data("decisions")
    assert sbo("decide", "accept", key.format(5), *SEEN, "--by", "reviewer")[0] == 0
    (d,) = store.data("decisions")["checks"].values()
    assert (d["by"], d["reason"], d["public"]) == ("reviewer", SEEN[1], list(SEEN[3:]))
    assert replay()[1] == []


def test_identity_is_recorded_for_the_reconciler(w, sbo):
    assert (
        sbo("decide", "identity", f"{WEEK}/1", "existing", "--reason", "same film", "--film", "big")[0] == 0
    )
    (d,) = store.data("decisions")["identity"].values()
    assert (d["choice"], d["film"], d["reason"], d["by"]) == ("existing", "big", "same film", "agent")


def test_a_reason_that_names_the_print_ends_with_it_exactly(w):
    """The site tells the Commission's misprint from a misreading by the reason's ending alone (site/src/lib/decided.ts),
    and its unit tests read the same cases: "refused" is one that names the print in any other way."""
    cases = store.load(store.ROOT / "site" / "tests" / "misprint-reasons.json")
    in_a_read = {"weeks_in_release": "week_in_release"}
    host = card(3, "Host") | {in_a_read.get(case["path"], case["path"]): case["print"] for case in cases}
    w.source(read(WEEK, host))
    w.write(store.DATA)
    for case in cases:
        path = f"entries/3/{case['path']}"
        ending = repr(f"Printed: {case['print']}") if case["print"] else "leave the Printed: ending out"
        for reason, gives in case["reasons"].items():
            try:
                assert set_figure(case["set"], reason, path)["reason"] == reason and gives != "refused", (
                    reason
                )
            except SystemExit as refusal:
                assert gives == "refused" and ending in str(refusal), reason
    with pytest.raises(SystemExit, match="is not a source of"):
        set_figure(case["set"], path=path, source="0" * 12)


def settled(w: World, path: str) -> dict:
    w.decisions = store.data("decisions")
    reports, _, review = w.go()
    assert review["open"] == []
    return field(reports, path.rsplit("/", 1)[-1])


def test_a_value_only_another_edition_prints_is_read_from_that_edition(w):
    w.source(read(WEEK, BIG))
    en = w.source(english(BIG | dict(week_revenue="4.1M")))
    w.write(store.DATA)
    reason = "The Arabic card prints 4.4 مليون, the English card 4.1M."
    for _ in range(2):  # and again with that decision on file
        assert set_figure("4.1M", reason)["source"] == en
    f = settled(w, FIGURE)
    assert (f["status"], f["value"], f["chosen"], f["set"]) == ("reviewed", 4_100_000, en, f["printed"][en])
    assert "source" not in set_figure("4.4 مليون", reason)


@pytest.mark.parametrize("b", [6, 5])
def test_a_value_the_first_editions_own_reader_or_auditor_read_stays_on_it(w, b):
    """Both editions print 6 and Arabic reader A misread it: from the English edition the value would leave the Arabic
    auditor's flag open."""
    a, b, x = (read(WEEK, card(1, "Big", n)) for n in (5, b, 6))
    ar = w.source(a, b, audit=x)
    w.source(english(card(1, "Big", 6)))
    w.write(store.DATA)
    assert "source" not in set_figure("6", "as the Arabic auditor read", COUNTER)
    f = settled(w, COUNTER)
    assert (f["chosen"], f["status"], f["value"]) == (ar, "reviewed", 6)


@pytest.mark.parametrize("ar, en", [("5", "6"), ("6", "5")])
def test_a_reason_that_ends_with_another_editions_print_is_refused_with_the_source_that_takes_it(w, ar, en):
    sources = [w.source(read(WEEK, card(1, "Big", ar))), w.source(english(card(1, "Big", en)))]
    w.write(store.DATA)
    misprinted = sources[0 if ar == "5" else 1]
    reason = "The reports before and after print weeks 5 and 7. Printed: 5"
    with pytest.raises(SystemExit, match=f"--source {misprinted}"):
        set_figure("6", reason, COUNTER)
    set_figure("6", reason, COUNTER, source=misprinted)
    f = settled(w, COUNTER)
    assert (f["chosen"], f["printed"][f["chosen"]], f["set"], f["note"]) == (misprinted, "5", "6", reason)
