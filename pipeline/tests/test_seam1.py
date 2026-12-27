"""Seam 1: from sources, raw reads and review decisions to report and film files.

Every test looks only at what `reconcile` or `sbo reconcile` gives. No model, no network.
"""

import pytest
from sbo import reconciler, report, store
from sbo.gate import reasons
from world import NEXT, WEEK, World, card, decided, english, field, figure, lost, read

GAP = "2026-09-19"  # two weeks after WEEK
REVENUE = "entries/1/week_revenue"
BIG = card(1, "Big", 2, 4.4, 88, 9.0, 180)
RUNNER = (card(1, "Runner", 1, 2.0, 40), card(1, "Runner", 2, 1.5, 30, 3.5, 70))
CLASSIC = (card(1, "Classic", 6, 2.0, 40, 30.0, 600), card(1, "Classic"))  # its week counter goes back to 1
BOMB = (  # one film under two titles, its total running on
    card(1, "شباب البومب", 3, 2.0, 40, 9.0, 180, country="SA"),
    card(1, "Shabab El Bomb", 4, 1.0, 20, 10.0, 200, country="SA"),
)


def two_weeks(first: dict, second: dict, end: str = NEXT) -> World:
    return World(read(WEEK, first), read(end, second))


def test_a_clean_week_gives_one_report_with_ten_entries_and_the_same_bytes_every_time():
    w = World(read(WEEK))
    reports, films, review = w.go()
    assert list(reports) == [WEEK] and len(reports[WEEK]["entries"]) == 10 and len(films) == 10
    assert (reports[WEEK]["start"], review) == ("2026-08-30", dict(held=[], open=[]))
    assert store.dumps(w.go()) == store.dumps((reports, films, review))


def test_two_editions_make_one_report_read_from_the_arabic_one():
    w = World()
    ar = w.source(read(WEEK, card(1, "عكس سير", country="SA")))
    en = w.source(english(card(1, "Aks Sir", 1, "1.0M", "20.0K", country="SA")))
    reports, films, review = w.go()
    f, film = field(reports), films["aks-sir"]
    assert (review["open"], f["chosen"], set(f["printed"])) == ([], ar, {ar, en})
    assert (film["title_ar"], film["title_latin"]) == ("عكس سير", "Aks Sir")
    assert reports[WEEK]["label_en"] == "First Week of September"


def test_a_figure_the_readers_disagree_on_is_published_with_its_flag_until_it_is_reviewed():
    w = World()
    w.source(read(WEEK, BIG), read(WEEK, BIG | dict(week_revenue="4.1 مليون")))
    reports, _, review = w.go(WEEK)
    f = field(reports)
    assert (f["status"], f["value"], reports[WEEK]["state"]) == ("flagged", 4_400_000, "published")
    assert [o["kind"] for o in review["open"]] == ["value"] and not reasons({}, reports, review, [])
    w.decisions = decided("fields", REVENUE, printed="4.4 مليون", evidence="made on other reads")
    assert field(w.go()[0])["note"] == "the review was made on other evidence"
    w.decisions = decided("fields", REVENUE, printed="4.4 مليون", evidence=f["evidence"])
    reports, _, review = w.go()
    f = field(reports)
    assert (f["status"], f["value"], f["note"]) == ("reviewed", 4_400_000, "checked")
    assert review["open"] == w.corrections == []  # the published value stands: nothing to correct
    # reviewed at the other value, the published one waits for a correction
    w.decisions["fields"][f"{WEEK}/{REVENUE}"]["printed"] = "4.1 مليون"
    assert w.kinds() == ["correction"] and field(w.live)["value"] == 4_400_000
    w.decisions |= decided("corrections", REVENUE, new=figure(4.1), date="2026-09-08")
    reports, _, review = w.go()
    assert (field(reports)["value"], review["open"]) == (4_100_000, [])
    assert [(c["old"]["value"], c["new"]["value"]) for c in w.corrections] == [(4_400_000, 4_100_000)]


def test_what_a_reader_was_unsure_of_is_flagged_though_the_reads_agree():
    rd = read(WEEK, unsure=["the total"])
    rd["entries"][2]["unsure"], rd["entries"][0]["unsure"] = ["rating"], ["flag"]
    reports, _, review = World(rd).go(WEEK)
    assert [(o["kind"], o["path"]) for o in review["open"]] == [
        ("value", "entries/3/rating"),
        ("unsure_unmatched", "entries/1"),  # a doubt that names no field we know still counts
        ("unsure_unmatched", "header"),
    ]
    assert "unsure" in field(reports, "rating", rank=3)["note"] and reports[WEEK]["state"] == "published"


def test_no_rating_printed_is_not_a_flag_but_an_unreadable_rating_or_country_is():
    cards = (
        card(1, "Plain", rating="", country="KSA"),
        card(2, "Odd", rating="??", country=" sa", rev=0.9, tix=18),
    )
    reports, _, review = World(read(WEEK, *cards)).go(WEEK)
    assert [
        (field(reports, k, rank=r)["status"], field(reports, k, rank=r)["value"])
        for r in (1, 2)
        for k in ("rating", "country")
    ] == [("confirmed", None), ("flagged", None), ("flagged", None), ("confirmed", "SA")]
    assert len(review["open"]) == 2 and reports[WEEK]["state"] == "draft"  # a value with no reading holds it


@pytest.mark.parametrize("shown", ["9.0", "??"])
def test_a_misprinted_unit_is_set_right_and_the_printed_text_stays_on_record(shown):
    w = World()
    src = w.source(read(WEEK, card(10, "Host", 1, "100.1 ألف", 2.5, "100.1 مليون", 2.5)))
    path = "entries/10/cum_revenue"
    assert w.flags() == [("price_total", path)]
    ev = report.evidence(dict(readings={f"{src}.{r}": "100.1 مليون" for r in "ab"}, unsure=[]))
    w.decisions = decided("fields", path, printed="100.1 ألف", evidence=ev)
    reports, _, review = w.go()
    f = field(reports, "cum_revenue", rank=10)
    assert (f["value"], f["status"], f["printed"][src], f["set"]) == (
        100_100,
        "reviewed",
        "100.1 مليون",
        "100.1 ألف",
    )
    assert review["open"] == []
    w.decisions["fields"][f"{WEEK}/{path}"]["printed"] = shown  # a review that sets no value settles nothing
    assert field(w.go()[0], "cum_revenue", rank=10)["status"] == "flagged"


# Placing a source in its week


HELD = {
    "dates that are no week": (read(WEEK, dates="31 - 5 2026"), None),
    "readers who place it apart": (read(WEEK), read(WEEK, dates="6 سبتمبر - 12 سبتمبر 2026")),
    "a reader who saw no dates": (read(WEEK), read(WEEK, dates="")),
    "readers of two languages": (read(WEEK), english()),
}


@pytest.mark.parametrize("why", HELD)
def test_a_source_two_readers_do_not_place_is_held(why):
    w = World()
    w.source(*HELD[why])
    reports, _, review = w.go()
    assert reports == {} and "do not give one report week" in review["held"][0]["reason"]


def test_a_source_waits_for_its_second_read_and_holds_every_new_week_back():
    w = World(read(WEEK))
    del w.reads[w.sha(w.source(read(NEXT))), "b"]
    reports, _, review = w.go(WEEK, NEXT)
    assert list(reports) == [WEEK] and reports[WEEK]["state"] == "draft"
    assert "one of its two reads" in review["held"][0]["reason"]


def test_a_new_week_waits_for_reads_of_todays_crops_and_a_published_one_stands():
    """`extract` could not cut an image with the new cutter and said so, yet its old read published the week."""
    w = World(read(WEEK))
    w.go(WEEK)
    w.source(read(NEXT))
    for rec in w.reads.values():
        rec["crop_version"] = 0
    reports, _, review = w.go(WEEK, NEXT)
    assert list(reports) == [WEEK] and reports[WEEK]["state"] == "published"
    (held,) = review["held"]
    assert held["candidates"] == [NEXT] and "older cutter" in held["reason"]


def test_the_printed_label_sets_the_month_and_is_checked_against_the_days():
    labels = {
        "2026-01-03": "الخامس من ديسمبر",
        "2026-05-02": "الخامس من أبريل",
        "2026-07-04": "الأول من يوليو",
    }
    w = World(*(read(end, label=f"الأسبوع {label}") for end, label in labels.items()))
    reports, _, review = w.go()
    assert [(r["month"], r["ordinal"]) for r in reports.values()] == [
        ("2025-12", 5),
        ("2026-04", 5),
        ("2026-07", 1),
    ]
    assert review["open"] == []
    w = World(read("2026-07-04", label="الأسبوع الخامس من يونيو"))
    assert w.kinds() == ["label_month"] and w.go()[0]["2026-07-04"]["month"] == "2026-06"


def test_a_later_image_of_an_edition_supersedes_the_earlier_one():
    cards = (read(WEEK, card(1, "Big", 1, x, 88)) for x in (4.4, 4.6))
    w = World()
    w.source(next(cards), day=7)
    new = w.source(next(cards), day=9)
    for undated in (False, True):
        if undated:  # with no dates it does so only when the fetcher saw it replaced at its own address
            for s in w.man.values():
                s["fetched_at"] = None
            assert w.kinds()[0] == "value"
            w.man[w.sha(new)]["replaces"] = next(iter(w.man))
        reports, _, review = w.go()
        assert (field(reports)["value"], field(reports)["chosen"], review["open"]) == (4_600_000, new, [])
        assert [s["current"] for s in reports[WEEK]["sources"]] == [False, True]


# The checks inside one report: the reads of one that breaks the rule, and of one that keeps it. Where a rule allows
# for the rounding of printed figures, the report that keeps it misses only by that rounding.
RULES = {
    # 1.0 million SAR for 100 thousand tickets is 10 SAR a ticket; for 25 thousand, 40
    "price_week": [[read(WEEK, card(1, "Big", 1, 1.0, t, 9.0, 200))] for t in (100, 25)],
    # the top 10 add up to 5.5 million, each figure to the nearest 0.1 million: a market of 4.5 million can hold them
    "top10_above_market": [[read(WEEK, revenue=r)] for r in (4.0, 4.5)],
    "films_below_10": [[read(WEEK, films=n)] for n in ("9", "10")],
    # a week of 1.0 million: a total of 0.6 million is below it, one of 0.8 million only by its rounding
    "cum_below_week": [[read(WEEK, card(1, "Big", cum=c))] for c in (0.6, 0.8)],
    "rank_order": [
        [read(WEEK, card(5, "Fifth", 1, r, t))] for r, t in ((5.0, 100), (0.7, 14))
    ],  # a tie passes
    "dates_unsure": [[read(WEEK, unsure=u), read(WEEK)] for u in (["date_range"], [])],
    "label": [[read(WEEK), read(WEEK, label=x)] for x in ("الأسبوع الثاني من سبتمبر", None)],
    "incomplete_read": [[read(WEEK), lost(read(WEEK), r)] for r in (7, 11)],
}


@pytest.mark.parametrize("rule", RULES)
def test_a_check_fires_on_a_report_that_breaks_its_rule_and_not_on_one_that_keeps_it(rule):
    broken, kept = RULES[rule]
    breaks, keeps = World(), World()
    breaks.source(broken[0], broken[-1])
    keeps.source(kept[0], kept[-1])
    assert (breaks.kinds(), keeps.kinds()) == ([rule], [])


def test_a_check_is_accepted_with_a_reason_until_what_it_says_changes():
    w = World()
    w.source(RULES["rank_order"][0][0], day=7)
    (c,) = w.go()[0][WEEK]["checks"]
    w.decisions = decided(
        "checks", f"rank_order/{c['path']}", evidence=c["evidence"], public=["As printed", "طبع"]
    )
    reports, _, review = w.go()
    (c,) = reports[WEEK]["checks"]
    assert (c["status"], c["public"], review["open"]) == ("accepted", ["As printed", "طبع"], [])
    w.source(read(WEEK, card(5, "Fifth", 1, 6.0, 120)), day=9)  # reissued with other figures
    assert w.kinds() == ["rank_order"]


def test_a_missing_or_incomplete_read_keeps_a_report_a_draft_and_cannot_be_waived():
    w = World(read(WEEK))
    sid = w.source(read(WEEK), lost(read(WEEK), 7))
    checks = w.go(WEEK)[0][WEEK]["checks"]
    w.decisions = {
        "checks": {
            f"{WEEK}/{c['rule']}/{c['path']}": dict(evidence=c["evidence"], reason="fine") for c in checks
        }
    }
    assert w.kinds(WEEK) == ["incomplete_read"] and not w.live
    whole = w.reads.pop((w.sha(sid), "b")) | dict(read=read(WEEK), complete=True)
    w.decisions = {"sources": {sid: dict(end=WEEK, lang="ar")}}  # placed by a person, for want of a read
    assert w.kinds(WEEK) == ["missing_read"] and not w.live
    w.reads[w.sha(sid), "b"] = whole
    assert w.kinds(WEEK) == [] and list(w.live) == [WEEK]


# The audit


def test_only_a_whole_independent_transcription_lets_a_report_out():
    ranks_only = dict(header={}, entries=[dict(rank=i) for i in range(1, 11)])
    for audit in (None, lost(read(WEEK), 10), ranks_only):
        w = World()
        w.source(read(WEEK), audit=audit)
        reports, _, review = w.go(WEEK)
        assert (reports[WEEK]["state"], reports[WEEK]["audited"], review["open"]) == ("draft", {}, [])
    sid = next(iter(w.man))[:12]
    w.audits[w.sha(sid)] = {"gemini": read(WEEK)}
    reports, _, review = w.go(WEEK)
    assert (reports[WEEK]["state"], reports[WEEK]["audited"]) == ("published", {sid: ["gemini"]})
    unaudited = {WEEK: reports[WEEK] | dict(audited={})}
    assert "no independent reader" in reasons({}, unaudited, review, [])[0]


def test_an_auditor_that_reads_something_else_raises_a_flag_on_it():
    w = World()
    theirs = read(WEEK, card(1, "مراتي  X", 1, 4.9, 88, 4.4), dates="6 سبتمبر - 12 سبتمبر 2026")
    # the image does not say in which order the two halves of the title are read
    w.source(read(WEEK, card(1, "X مراتي", 1, 4.4, 88)), audit=theirs)
    reports, _, review = w.go(WEEK)
    assert [(o["kind"], o["path"]) for o in review["open"]] == [("audit", REVENUE), ("audit", "label")]
    assert "reads '4.9 مليون' where we read '4.4 مليون'" in review["open"][0]["message"]
    assert (reports[WEEK]["state"], field(reports)["value"]) == ("published", 4_400_000)


def test_an_audit_by_a_model_that_made_a_read_of_the_image_does_not_count(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(store, "DATA", tmp_path)
    w = World()
    sid = w.source(read(WEEK), audit=None)
    reader = "claude-fable-5-2"  # read B fell to the auditor's own model
    for audits, state in (dict(claude=reader), "draft"), (dict(claude=reader, grok="grok-4.7"), "published"):
        w.audits[w.sha(sid)] = dict.fromkeys(audits, read(WEEK))
        w.write(tmp_path, b=reader, **audits)
        assert reconciler.run(publish="all") == 0
        rep = store.reports()[WEEK]
        assert (rep["state"], rep["audited"]) == (state, {sid: ["grok"]} if "grok" in audits else {})
        assert f"not counted: {sid}.claude.json" in capsys.readouterr().out


# One week against the week before


FOLLOWS = {  # (the film's card in WEEK, its next card, the week of that one): the checks that fire on it
    "one week on": (*RUNNER, NEXT, []),
    "two weeks on, the counter up by two": (RUNNER[0], card(1, "Runner", 3, 1.0, 20, 4.0, 80), GAP, []),
    "a total that fell across a gap": (
        RUNNER[0],
        card(1, "Runner", 3, 1.0, 20, 1.5, 60),
        GAP,
        [("cum_fell", "flagged", "cum_revenue")],
    ),
    "a total revised inside the band": (
        card(1, "Runner", 1, 10.0, 200),
        card(1, "Runner", 2, 5.0, 100, 15.4, 300),
        NEXT,
        [("cum_band", "noted", "cum_revenue")],
    ),
    "a total beyond the band": (
        card(1, "Runner", 1, 9.0, 180),
        card(1, "Runner", 2, 4.0, 80, 12.0, 260),
        NEXT,
        [("cum_band", "flagged", "cum_revenue")],
    ),
    "a counter that jumps": (
        RUNNER[0],
        RUNNER[1] | dict(week_in_release=5),
        NEXT,
        [("week_counter", "flagged", "weeks_in_release")],
    ),
    "another flag": (
        RUNNER[0],
        RUNNER[1] | dict(country="GB"),
        NEXT,
        [("country_changed", "noted", "country")],
    ),
}


@pytest.mark.parametrize("case", FOLLOWS)
def test_an_entry_is_checked_against_the_films_last_one_before_and_after_it_is_published(case):
    first, second, end, fires = FOLLOWS[case]
    w = two_weeks(first, second, end)
    for _ in range(3):  # new, as it is published, and pinned to its film and run
        reports, films, _ = w.go(WEEK, end)
        assert [
            (c["rule"], c["status"], c["path"].rsplit("/", 1)[-1]) for c in reports[end]["checks"]
        ] == fires
        assert films["runner"]["runs"] == [dict(id="runner/1", first=WEEK, last=end, weeks=[WEEK, end])]
        assert films["runner"]["country"] == second["country"]


def test_an_older_week_that_arrives_late_joins_the_published_run_and_is_checked_against_it():
    w = World(read(NEXT, RUNNER[1]))
    reports, _, _ = w.go(NEXT)
    assert reports[NEXT]["entries"][0]["first_reported_week"] == 2
    w.source(read(WEEK, card(1, "Runner", 1, 5.0, 100)))  # its total is above the published one
    reports, films, _ = w.go()
    assert reports[NEXT]["entries"][0]["run_id"] == "runner/1" and reports[NEXT]["state"] == "published"
    assert films["runner"]["runs"][0]["weeks"] == [WEEK, NEXT]
    assert set(w.kinds(end=NEXT)) == {"cum_band"}


# Which film


def test_a_counter_that_goes_back_is_a_question_until_a_person_says_what_it_is():
    w = two_weeks(*CLASSIC)
    reports, _, _ = w.go()
    assert w.kinds() == ["identity"]
    (c,) = reports[NEXT]["checks"]
    w.decisions = decided("checks", "identity/entries/1", NEXT, evidence=c["evidence"])
    assert w.kinds() == ["identity"]  # accepting the check answers nothing
    for choice, runs in {
        "new_run": ["classic/1", "classic/2"],
        "new_film": ["classic/1", "classic-2/1"],
        "existing": ["classic/1", "classic/1"],
    }.items():
        w.decisions = decided("identity", "1", NEXT, choice=choice)
        for _ in range(3):  # the addresses are the same on every replay
            reports, _, review = w.go()
            assert [reports[end]["entries"][0]["run_id"] for end in (WEEK, NEXT)] == runs
            assert not [o for o in review["open"] if o["kind"] == "identity"]


def test_publishing_an_entry_does_not_answer_which_film_it_is():
    w = two_weeks(*CLASSIC)
    first = w.go(WEEK, NEXT)[2]
    assert [o["kind"] for o in first["open"]] == ["identity"] and w.go()[2] == first
    # the entry was published as a run of its own: moving it is a correction
    w.decisions = decided("identity", "1", NEXT, choice="existing")
    assert w.go()[2] == first
    w.decisions = decided("identity", "1", NEXT, choice="new_run")
    assert w.kinds() == []


def test_a_film_that_changes_its_printed_title_is_a_question():
    w = two_weeks(*BOMB)
    films = w.go()[1]
    assert w.kinds() == ["identity"] and sum(f["country"] == "SA" for f in films.values()) == 2
    first = next(f["id"] for f in films.values() if f["title_ar"])
    w.registry = {}
    w.decisions = decided("identity", "1", NEXT, choice="existing", film=first)
    reports, films, review = w.go()
    assert review["open"] == [] and reports[NEXT]["entries"][0]["run_id"] == f"{first}/1"
    assert films[first]["title_latin"] == "Shabab El Bomb" and len(films[first]["runs"][0]["weeks"]) == 2
    w.decisions["identity"][f"{NEXT}/1"]["film"] = "nobody"
    assert "which no earlier report holds" in w.go()[2]["open"][0]["message"]
    # under a new flag too, it is still a question, and says so
    (q,) = two_weeks(BOMB[0], BOMB[1] | dict(country="AE")).go()[2]["open"]
    assert q["kind"] == "identity" and "SA" in q["message"] and "AE" in q["message"]


def test_a_title_a_reviewer_chose_names_the_film():
    ours, turned = (card(1, t, 2, 1.0, 20, 3.0, 60, country="EG") for t in ("إكس مراتي", "مراتي إكس"))
    w = World(read(WEEK, card(1, "إكس مراتي", 1, 2.0, 40, country="EG")))
    w.source(read(NEXT, turned), read(NEXT, ours))
    f = field(w.go()[0], "title", NEXT)
    assert f["status"] == "flagged"
    w.decisions = decided("fields", "entries/1/title", NEXT, printed="إكس مراتي", evidence=f["evidence"])
    reports, films, review = w.go()
    (film,) = (x for x in films.values() if x["country"] == "EG")
    assert (review["open"], film["title_ar"], film["runs"][0]["weeks"]) == ([], "إكس مراتي", [WEEK, NEXT])
    assert reports[NEXT]["entries"][0]["film_id"] == reports[WEEK]["entries"][0]["film_id"] == film["id"]
    w.decisions["titles"] = {
        k: "My Ex" for k in film["keys"]
    }  # and a reviewer's Latin title gives the address
    w.registry = {}
    assert "my-ex" in w.go()[1]


# Publishing and correcting


def test_reports_are_published_oldest_first():
    w = World(read(WEEK), read(NEXT))
    assert [r["state"] for r in w.go(NEXT)[0].values()] == ["draft", "draft"]
    assert [r["state"] for r in w.go(WEEK, NEXT)[0].values()] == ["published", "published"]


def corrected(old: float, new: float, day: int, **more) -> dict:
    return decided(
        "corrections", REVENUE, old=figure(old), new=figure(new), date=f"2026-09-{day:02d}", **more
    )


def test_a_published_figure_moves_only_through_a_correction_and_each_move_needs_its_own():
    def reissue(x: float, day: int) -> str:
        return w.source(read(WEEK, card(1, "Big", 2, x, 88, 9.0, 180)), day=day)

    w = World()
    old = reissue(4.4, 7)
    w.go(WEEK)
    base, new = dict(w.live), reissue(4.6, 9)
    w.decisions = corrected(4.0, 4.6, 9)  # it names another old value
    reports, _, review = w.go()
    assert (field(reports)["value"], field(reports)["chosen"], w.corrections) == (4_400_000, old, [])
    (o,) = review["open"]
    assert o["kind"] == "correction" and "data/decisions.json" in o["message"]
    assert reasons(base, reports, review, []) == []  # an open question holds nothing back
    w.decisions = corrected(4.4, 4.6, 9)
    reports, _, review = w.go()
    assert (field(reports)["value"], field(reports)["chosen"], review["open"]) == (4_600_000, new, [])
    up = w.corrections
    assert [(c["path"], c["reason"], c["old"]["value"]) for c in up] == [(REVENUE, "checked", 4_400_000)]
    assert reasons(base, reports, review, up) == []
    assert "no correction entry" in reasons(base, reports, review, [])[0]
    # the Commission goes back: the first correction does not cover the way back
    base, _ = dict(w.live), reissue(4.4, 11)
    assert w.kinds() == ["correction"] and field(w.live)["value"] == 4_600_000
    w.decisions = corrected(4.6, 4.4, 11)
    reports, _, review = w.go()
    down = w.corrections
    assert field(reports)["value"] == 4_400_000 and "no correction" in reasons(base, reports, review, up)[0]
    assert reasons(base, reports, review, up + down) == []
    # up again: only the latest entry for a figure explains its change
    assert "no correction" in reasons(reports, base, review, up + down)[0]
    assert reasons(reports, base, review, up + down + up) == []


def test_a_films_page_keeps_the_published_title_when_a_new_reading_gives_another():
    w = World(read(WEEK, card(1, "King")))
    w.go(WEEK)
    for rec in w.reads.values():
        rec["read"] = read(WEEK, card(1, "Kong"))
    reports, films, review = w.go()
    entry = reports[WEEK]["entries"][0]
    assert films[entry["film_id"]]["title_latin"] == "King" and "Kong" not in str(films)
    assert ("correction", "entries/1/title") in [(o["kind"], o["path"][:15]) for o in review["open"]]


def test_the_title_an_english_edition_printed_stands_when_it_is_read_again():
    """The film is named from what both editions print, and only the Arabic title was protected."""
    w = World(read(WEEK, card(1, "الملك")))
    w.source(english(card(1, "King")))
    w.go(WEEK)
    for (sha, _), rec in w.reads.items():
        if sha == w.sha("2".zfill(12)):
            rec["read"] = english(card(1, "Kong"))
    w.audits = {sha: {"x": w.reads[sha, "a"]["read"]} for sha in w.man}
    reports, films, review = w.go()
    assert films[reports[WEEK]["entries"][0]["film_id"]]["title_latin"] == "King" and "Kong" not in str(films)
    assert [(o["kind"], o["path"]) for o in review["open"]] == [("correction", "entries/1/title")]


def test_a_new_image_of_the_english_edition_renames_a_film_only_through_a_correction():
    w = World()
    w.source(read(WEEK, card(1, "الملك")), day=7)
    w.source(english(card(1, "King")), day=8)
    base = w.go(WEEK)[0]
    new = w.source(english(card(1, "Kong")), day=9)

    def names() -> list[str]:
        return [f["title_latin"] for f in w.go()[1].values() if f["title_ar"] == "الملك"]

    (o,) = w.go()[2]["open"]
    assert (names(), o["kind"], o["path"], o["new"]) == (
        ["King"],
        "correction",
        "entries/1/title",
        {new: "Kong"},
    )
    w.decisions = decided("corrections", "entries/1/title", new=o["new"], date="2026-09-10")
    reports, films, review = w.go()
    assert review["open"] == [] and "Kong" in str(films)
    assert [(c["old"]["value"], c["new"]["value"]) for c in w.corrections] == [("King", "Kong")]
    assert reasons(base, reports, review, w.corrections) == []
    assert w.go()[0] == reports and w.corrections == []  # once


def test_a_published_title_in_doubt_stands_when_a_new_reading_is_in_doubt_too():
    w = World()
    w.source(read(WEEK, card(1, "King")), read(WEEK, card(1, "Kind")))
    first = w.go(WEEK)[0][WEEK]["entries"][0]
    assert first["title"]["status"] == "flagged"
    for (_, role), rec in w.reads.items():
        rec["read"] = read(WEEK, card(1, "Kong" if role == "a" else "Kings"))
    reports, films, _ = w.go()
    entry = reports[WEEK]["entries"][0]
    assert entry["title"]["printed"] == first["title"]["printed"] and "Kong" not in str(films)
    late = w.source(english(card(1, "The King")))
    assert w.go()[0][WEEK]["entries"][0]["title"]["printed"][late] == "The King"


def test_a_correction_can_move_a_published_entry_to_another_film():
    w = two_weeks(*BOMB)
    w.decisions = decided("identity", "1", NEXT, choice="new_film")
    reports = w.go(WEEK, NEXT)[0]
    base, first, wrong = dict(w.live), *(reports[end]["entries"][0]["run_id"] for end in (WEEK, NEXT))
    path = "entries/1/film"

    def stands() -> str:
        return w.go()[0][NEXT]["entries"][0]["run_id"]

    w.decisions = decided("identity", "1", NEXT, choice="existing", film=first.split("/")[0])
    assert stands() == wrong != first  # published: the new decision alone moves nothing
    w.decisions |= decided("corrections", path, NEXT, old="not-this/1", date="2026-09-20")
    assert stands() == wrong
    w.decisions |= decided("corrections", path, NEXT, old=wrong, date="2026-09-20")
    reports, _, review = w.go()
    log = w.corrections
    assert [(c["path"], c["old"]["value"], c["new"]["value"]) for c in log] == [(path, wrong, first)]
    assert not reasons(base, reports, review, log) and reasons(base, reports, review, [])
    w.decisions |= decided("identity", "1", NEXT, choice="new_film")
    assert stands() == first and not w.corrections  # used up: the entry is pinned where it now stands


def test_a_second_edition_that_confirms_adds_a_source_and_one_that_differs_waits_for_a_person():
    w = World()
    w.source(read(WEEK, BIG), day=7)
    w.go(WEEK)
    w.source(english(card(1, "Big", 2, "4.4M", "88.0K", "9.0M", "180.0K")), day=8)
    reports, _, review = w.go()
    assert review["open"] == w.corrections == [] and len(reports[WEEK]["revenue"]["printed"]) == 2
    w.source(read(WEEK, BIG | dict(week_revenue="4.6 مليون")), day=9)
    reports, _, review = w.go()
    assert [s["lang"] for s in reports[WEEK]["sources"]] == ["ar", "ar", "en"]
    assert field(reports)["value"] == 4_400_000 and [o["kind"] for o in review["open"]] == ["value"]


def test_a_published_report_whose_images_are_gone_stands_with_its_films_and_a_person_is_told():
    w = World(read(WEEK))
    before, films, _ = w.go(WEEK)
    live = before[WEEK]
    w.man.clear()
    reports, kept, review = w.go()
    assert kept == films and reports[WEEK]["entries"] == live["entries"]
    assert (
        reports[WEEK]["revenue"] == live["revenue"] and "no longer be rebuilt" in review["open"][0]["message"]
    )


def test_the_gate_refuses_what_a_merge_may_not_change():
    w = World(read(WEEK), read(NEXT))
    base, _, review = w.go(WEEK, NEXT)
    assert reasons(base, base, review, []) == reasons({}, base, review, []) == []
    bent = {
        "was published and is no longer": base | {WEEK: base[WEEK] | dict(state="draft")},
        f"{NEXT} was published and is no longer": {WEEK: base[WEEK]},
        "the published week's month changed": base | {WEEK: base[WEEK] | dict(month="2026-08")},
        "the published week's ordinal changed": base | {WEEK: base[WEEK] | dict(ordinal=5)},
        "it is not a full report": base | {WEEK: base[WEEK] | dict(entries=base[WEEK]["entries"][:9])},
    }
    for why, reports in bent.items():
        assert any(why in line for line in reasons(base, reports, review, [])), why
    held = review | dict(held=[dict(source="x", reason="y")])
    drafts = {end: r | dict(state="draft") for end, r in base.items()}
    assert "could not be placed" in reasons(drafts, base, held, [])[0]  # publishing them now is new
    assert reasons(base, base, held, []) == []
    ahead = base | {WEEK: drafts[WEEK]}
    assert reasons(drafts, ahead, review, []) == [f"{NEXT} is published ahead of the draft {WEEK}"]


def test_a_published_week_that_waits_for_another_audit_does_not_hold_a_new_one_back():
    w = World(read(WEEK))
    base = w.go(WEEK)[0]
    w.source(english(), audit=None)  # its English edition came late, and nobody has audited it
    w.source(read(NEXT))
    reports, _, review = w.go(WEEK, NEXT)
    assert [r["state"] for r in reports.values()] == ["published", "published"]
    assert report.not_ready(reports[WEEK]) and reasons(base, reports, review, []) == []
    assert "no independent reader" in reasons({}, reports, review, [])[0]


@pytest.mark.parametrize("wants", ["an audit", "a whole read"])
def test_a_published_week_stands_as_it_was_until_its_new_image_is_read_whole_and_audited(wants):
    ours = read(WEEK, card(1, "الملك"))
    w = World()
    w.source(ours, day=7, audit=read(WEEK, card(1, "الملك", tix=21)))
    before, films, _ = w.go(WEEK)
    new = english(card(1, "King"))
    late = w.source(new, lost(new, 4) if wants == "a whole read" else None, day=8, audit=None)
    again = w.source(ours, day=9, audit=None)  # and the Arabic image was replaced
    reports, now, _ = w.go()
    stood = {k: v for k, v in before[WEEK].items() if k not in ("sources", "audited")}
    assert {k: reports[WEEK][k] for k in stood} == stood and now == films and "audit" in w.kinds()
    assert {late, again} < {s["id"] for s in reports[WEEK]["sources"]}
    assert "no independent reader" in str(report.not_ready(reports[WEEK])) and w.go()[0] == reports
    for sha in w.man:
        w.reads[sha, "b"] = w.reads[sha, "a"] | dict(role="b")
        w.audits[sha] = {"x": w.reads[sha, "a"]["read"]}
    assert [f["title_latin"] for f in w.go()[1].values() if f["title_ar"] == "الملك"] == ["King"]
    assert "audit" not in w.kinds()


def test_an_older_week_that_arrives_late_is_published_after_the_newer_one_and_holds_nothing_back():
    w = World(read(NEXT))
    base = w.go(NEXT)[0]
    w.source(read(WEEK), audit=None)
    reports, _, review = w.go(WEEK, NEXT)
    assert [r["state"] for r in reports.values()] == ["draft", "published"]
    assert reasons(base, reports, review, []) == []
    w.source(read(GAP))
    assert w.go(WEEK, NEXT, GAP)[0][GAP]["state"] == "draft"  # a new one still waits for its turn


def test_the_command_publishes_what_is_ready_and_a_plain_replay_changes_nothing(
    monkeypatch, tmp_path, capsys
):
    monkeypatch.setattr(store, "DATA", tmp_path)
    w = World()
    for day, end in (7, WEEK), (14, NEXT):
        w.source(read(end), day=day)
    w.source(read(GAP), day=21, audit=None)
    w.write(tmp_path)

    def states(**options) -> list[str]:
        assert reconciler.run(**options) == 0
        return [r["state"] for r in store.reports().values()]

    assert states(publish=WEEK) == states() == ["published", "draft", "draft"]
    assert reconciler.run(check=True) == 0
    assert states(publish="all") == ["published", "published", "draft"]
    said = capsys.readouterr().out
    assert "reports 3 (2 published)" in said
    assert f"not ready to publish: 1 reports, such as {GAP}: no independent reader has audited" in said
    weeks = {x["end_date"]: x for x in store.data("weeks")}
    assert (weeks[NEXT]["state"], weeks["2026-08-29"]["report"], weeks["2026-08-29"]["pending"]) == (
        "published",
        False,
        False,
    )
    store.put("films", {})
    assert (
        reconciler.run(check=True) == 1
        and "differ from the replay: ['films.json']" in capsys.readouterr().out
    )


def test_a_draft_whose_image_is_held_is_taken_back(monkeypatch, tmp_path):
    monkeypatch.setattr(store, "DATA", tmp_path)
    w = World(read(WEEK), read(NEXT))
    w.write(tmp_path)
    assert reconciler.run(publish=WEEK) == 0
    for f in (tmp_path / "reads").glob("*.json"):  # the cutter changed, and `extract` could not cut again
        store.save(f, store.load(f) | dict(crop_version=0))
    assert reconciler.run() == reconciler.run(check=True) == 0
    assert list(store.reports()) == [WEEK]
