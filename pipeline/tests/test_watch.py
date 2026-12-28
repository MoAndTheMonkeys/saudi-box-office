"""Dry tests of the run's failures: each way the unattended run can fail, made up as facts, must come out
of `sbo watch` as a line that names it, and rings the alarm (exit 1) only when it is a fault."""

import datetime as dt
import io
import json
from typing import Any
from unittest.mock import Mock

import pytest
from sbo import delivery, spend, store, watch
from world import spent_already

NOW = dt.datetime(2026, 12, 14, 10, 0, tzinfo=dt.UTC)  # 13:00 in Riyadh, after the 09:10 run
WALL = dict(status=302, location="https://example.cloudflareaccess.com/cdn-cgi/access/login")
MEDIA = "https://film.moc.gov.sa/-/media/Files/Tickets/"
OLD, NEW = "2026-12-05", "2026-12-12"
RENEW = "Make a new one and set its date here."


def ago(hours: float) -> str:
    return (NOW - dt.timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture
def day(monkeypatch, box, capsys):
    """A day on this box, healthy unless told otherwise: (the exit code, the lines `sbo watch` prints).
    `new`: a newer image fetched this many hours ago, whose report is in `state` (None: it has none)."""
    monkeypatch.setattr(store, "ROOT", box)

    def look(
        checked: float = 3,
        new: float | None = None,
        state: str | None = "published",
        quiet: str = OLD,
        site: dict | None = None,
        public: bool = False,
        use_public_files: bool = False,
        git: dict | None = None,
        cycle: dict | None = None,
        expiries: tuple = (),
        **files: Any,
    ) -> tuple[int, list[str]]:
        def image(sha: str, name: str, fetched: float | None) -> dict:
            return {sha: dict(name=name, fetched_at=fetched and ago(fetched), last_checked=ago(checked))}

        store.put("sources", image("a", "old.png", None) | (image("b", "new.png", new) if new else {}))
        reports = {quiet: ("published", "a")} | ({NEW: (state, "b")} if new and state else {})
        for end, (is_, sha) in reports.items():
            store.put(f"reports/{end}", dict(end_date=end, state=is_, sources=[dict(sha256=sha)]))
        for name, record in files.items():
            store.put(name, record)
        store.save(store.STORE / "cycle.json", cycle or {})
        store.save(box / "ops" / "expiries.json", list(expiries[:1]))
        store.save(store.STORE / "expiries.json", list(expiries[1:]))
        store.save(box / "site" / "launch.json", dict(address="https://sbo.example", public=public))

        if site is not None or not use_public_files:
            monkeypatch.setattr(watch, "site_facts", lambda address, **kw: WALL if site is None else site)
        monkeypatch.setattr(watch, "git_facts", lambda now: git or {})
        capsys.readouterr()
        code = watch.run(NOW.isoformat())
        return code, capsys.readouterr().out.splitlines()

    return look


def test_a_new_checkout_before_the_next_cycle_still_checks_the_last_verified_site(day, monkeypatch):
    files = {f"/data/{name}": name.encode() for name in delivery.DOWNLOADS}
    files["/data/sbo.json"] = json.dumps({"reports": [{"end_date": OLD}]}).encode()
    hashes = {name: store.sha256(files[f"/data/{name}"]) for name in delivery.DOWNLOADS}
    receipt = dict(release="published", commit="first", files=hashes)
    files["/data/release.json"] = json.dumps(receipt).encode()
    for page in ("en", "ar", "en/compare", "ar/compare"):
        files[f"/{page}/"] = b'<meta name="sbo-release" content="published">'
    opener = Mock()
    opener.open.side_effect = lambda request, timeout: io.BytesIO(files[request.selector])
    monkeypatch.setattr(watch.urllib.request, "build_opener", lambda handler: opener)
    monkeypatch.setattr(delivery, "fingerprint", lambda: "new checkout")
    cycle = dict(stage="idle", checked=ago(0.2), verified=receipt)
    assert day(public=True, cycle=cycle, use_public_files=True)[0] == 0
    files["/data/films.csv"] = b"stale"
    code, lines = day(public=True, cycle=cycle, use_public_files=True)
    assert code == 1 and "stale or incomplete films.csv" in lines[0]


def test_a_healthy_day_is_all_good(day):
    still_working = dict(new=2, state="draft", git=dict(dirty_hours=1.5))
    for facts in ({}, dict(new=3), still_working):
        code, (line,) = day(**facts)
        assert code == 0 and line.startswith("watch: all good (pages last checked " + ago(3))
    assert "the site is private and answered 302" in line and "paid reads" not in line


def failing(hours: float) -> dict:
    return dict(failing={MEDIA + "box%20office%2050.png": dict(since=ago(hours), why="status 404")})


def unrecognised(hours: float) -> dict:
    return dict(unrecognised={MEDIA + "weekly%20report%2051.png": dict(since=ago(hours))})


BEHIND = dict(status=200, reports=1, through=OLD)
FRESH = dict(status=200, reports=2, through=NEW)
SHAPE = "or the fetch failed: the Commission's page did not answer or changed its shape."
FAULTS: dict[str, tuple[dict, list[str]]] = {
    "no run for two days": (
        dict(checked=51),
        ["has not checked the Commission's pages for 2 days", SHAPE],
    ),
    "a report never read": (
        dict(new=40, state=None, review=dict(held=[dict(name="new.png", reason="not read yet")])),
        ["1 report image(s)", "still not published", "40 hours ago (new.png: not read yet)"],
    ),
    "a report left as a draft": (dict(new=40, state="draft"), ["The run stopped before publishing"]),
    "work not committed": (dict(git=dict(dirty_hours=9)), ["not committed for 9 hours"]),
    "work not pushed": (dict(git=dict(unpushed_hours=30)), ["not pushed to GitHub for 30 hours"]),
    "a private site open to everyone": (dict(site=BEHIND), ["open to everyone"]),
    "a private site that is missing": (dict(site=dict(status=404, location=None)), ["answered 404"]),
    "a redirect to another place": (
        dict(site=dict(status=302, location="https://example.com/")),
        ["instead of the sign-in wall"],
    ),
    "a site that is down": (dict(site=dict(status=None, error="timed out")), ["does not answer: timed out."]),
    "a public site behind a wall": (dict(public=True), ["visitors do not get the pages"]),
    "a public site a week behind": (
        dict(new=20, site=BEHIND, public=True),
        [f"shows 1 reports through {OLD}; the data holds 2 through {NEW}", "The deploy did not happen"],
    ),
    "a public site that shows nothing": (
        dict(site=dict(status=200, reports=0), public=True),
        ["shows 0 reports"],
    ),
    "a public site with other bytes": (
        dict(new=20, site=FRESH | dict(mismatch="stale films.csv"), public=True),
        ["The deploy did not happen as expected: stale films.csv."],
    ),
    "an image that will not download": (
        dict(fetch=failing(40)),
        ["box office 50.png", "for 40 hours (status 404)", "newest report may be stuck"],
    ),
    "an image not taken for a report": (
        dict(fetch=unrecognised(40)),
        ["has listed weekly report 51.png for 40 hours", "does not take it for a report", MEDIA],
    ),
    "a cycle that stopped looking": (
        dict(cycle=dict(checked=ago(2), stage="idle")),
        ["Discovery has not checked both listings"],
    ),
    "a release that hangs": (
        dict(cycle=dict(checked=ago(0), stage="testing", pending=ago(1.2))),
        [f"Release pending since {ago(1.2)} at testing."],
    ),
    "a site that is not the release on record": (
        dict(
            cycle=dict(checked=ago(0), verified=dict(release="x")), site=WALL | dict(proof=dict(release="y"))
        ),
        ["differs from the recorded deployment receipt"],
    ),
}


@pytest.mark.parametrize("case", FAULTS)
def test_a_failure_is_one_fault_that_names_it(day, case):
    facts, says = FAULTS[case]
    code, lines = day(**facts)
    assert code == 1 and len(lines) == 2 and lines[0].startswith("FAULT: "), lines
    assert all(words in lines[0] for words in says) and lines[1].startswith("watch: 1 fault(s) (")


BANNER = MEDIA + "weekly%20report%2051.png"
QUIET: dict[str, tuple[dict, str]] = {
    "an image failing for a day": (dict(fetch=failing(watch.CHECK_HOURS - 1)), "all good"),
    "an image unrecognised for a day": (dict(fetch=unrecognised(watch.CHECK_HOURS - 1)), "all good"),
    "an image a person looked at": (
        dict(fetch=unrecognised(40), decisions=dict(not_reports={BANNER: dict(reason="A banner.")})),
        "all good",
    ),
    "a public site up to date": (dict(new=20, site=FRESH, public=True), "all good"),
    # the previous version stays up until the new one passes: no fault, and never called good
    "a release under way": (
        dict(new=20, site=BEHIND, public=True, cycle=dict(checked=ago(0), stage="testing", pending=ago(0.5))),
        f"pending at testing since {ago(0.5)}",
    ),
}


@pytest.mark.parametrize("case", QUIET)
def test_what_a_day_may_bring_rings_no_alarm(day, case):
    facts, verdict = QUIET[case]
    code, lines = day(**facts)
    assert code == 0 and len(lines) == 1 and lines[0].startswith(f"watch: {verdict} (")


def test_weeks_without_a_new_report_are_a_note(day):
    code, lines = day(quiet="2026-11-21")
    assert code == 0 and lines[0].startswith(
        "note: No report newer than the week ending 2026-11-21 (23 days)"
    )
    assert len(lines) == 2 and lines[1].startswith("watch: all good (")


@pytest.mark.parametrize(
    "ends, line",
    [
        ("2026-12-29", None),  # 15 days ahead
        ("2026-12-28", "note: The key: end date 2026-12-28 (in 14 days)"),
        ("2026-12-18", "note: The key: end date 2026-12-18 (in 4 days)"),
        ("2026-12-17", "renew: The key: end date 2026-12-17 (in 3 days)"),
        ("2026-12-15", "renew: The key: end date 2026-12-15 (in 1 day)"),
        ("2026-12-14", "renew: The key: end date 2026-12-14 (today)"),
        ("2026-12-10", "renew: The key: end date 2026-12-10 (4 days ago)"),
    ],
)
def test_a_dated_thing_is_a_note_two_weeks_ahead_and_a_renewal_three_days_ahead(day, ends, line):
    key = dict(name="The key", ends=ends, by="the maintainer", renew=RENEW)
    code, lines = day(expiries=(key,))
    assert code == 0 and lines[:-1] == ([f"{line}, renewed by the maintainer. {RENEW}"] if line else [])
    due = line and line.startswith("renew")
    assert lines[-1].startswith("watch: the run is fine; 1 renewal is due (" if due else "watch: all good (")
    code, lines = day(expiries=(key, key), checked=40)  # a run fault rings the alarm whatever is due
    verdict = "watch: 1 fault(s); 2 renewals are due (" if due else "watch: 1 fault(s) ("
    assert code == 1 and lines[0].startswith("FAULT") and lines[-1].startswith(verdict)


def test_the_months_spend_on_the_paid_reads_is_given(day):
    spent_already(3.42, NOW)
    code, (line,) = day()
    assert code == 0 and line.endswith(f"; the paid reads spent $3.42 of ${spend.CAP_USD:.0f} this month)")


def test_the_list_of_dated_things_is_complete_and_readable():
    for e in store.load(store.ROOT / "ops" / "expiries.json"):
        assert set(e) == {"name", "ends", "by", "renew"} and dt.date.fromisoformat(e["ends"])
        assert e["by"] in ("the maintainer", "an agent") and e["renew"].endswith(".")


def test_the_films_to_come_raise_the_alarm_once_a_weekly_read_was_missed():
    now = dt.datetime(2027, 1, 6, 12, tzinfo=dt.UTC)
    assert list(watch.coming_faults(now, "2026-12-27")) == list(watch.coming_faults(now, None)) == []
    (fault,) = watch.coming_faults(now, "2026-12-26")
    assert "11 days ago" in fault
