"""The publishing cycle on a real git repository with the real reconciler: interruption, restart, the review limit and
the deployment receipt. Nothing outside is written: the site is a dict."""

import json
import subprocess

import pytest
from sbo import cycle, delivery, extractor, fetcher, reconciler, settings, store, watch
from world import NEXT, WEEK, World, decided, figure, read

NOW = "2026-09-14T12:37:00Z"


class Outside:
    """What the cycle does outside its own files, each call noted. `stops` names a stage that fails the first time."""

    def __init__(self, monkeypatch, week: World) -> None:
        self.patch, self.week = monkeypatch, week
        self.calls: list[str] = []
        self.live: dict[str, bytes] = {}
        self.stops = ""
        self.extras: list[str] = []
        self.broken: set[str] = set()
        self.finds = True
        for name in ("cloud", "command", "tell"):
            monkeypatch.setattr(cycle, name, getattr(self, name))
        monkeypatch.setattr(cycle, "ready", lambda thread: None)
        monkeypatch.setattr(cycle, "changed", lambda: self.finds)
        monkeypatch.setattr(cycle.time, "sleep", lambda s: None)
        monkeypatch.setattr(watch, "site_facts", self.site)
        monkeypatch.setattr(fetcher, "now", lambda: NOW)

    def note(self, stage: str) -> None:
        self.calls.append(stage)
        if stage == self.stops and self.calls.count(stage) == 1:
            raise RuntimeError(stage)

    def cloud(self, *args: str, key: str = cycle.CLOUDFLARE, **options) -> int:
        if args[-1] in {*cycle.BESIDE, "visits"}:
            assert key == (cycle.TMDB if args[-1] in cycle.BESIDE else cycle.CLOUDFLARE)
            self.extras.append(args[-1])
            if args[-1] in self.broken:
                raise subprocess.CalledProcessError(1, args)
            if args[-1] == "posters":
                store.put("posters", {film: {} for film in store.data("films")})
            return 0
        self.note("fetch" if args[-1] == "fetch" else "deploying")
        if args[-1] == "fetch":
            self.fetch()
        else:
            assert cycle.git("rev-parse", "HEAD") == cycle.git("rev-parse", "origin/main")
            served = (store.ROOT / "site/dist/data").iterdir()
            self.live |= {f"/data/{p.name}": p.read_bytes() for p in served}
        return 0

    def fetch(self) -> None:
        self.week.source(read(NEXT), day=14)
        store.put("sources", self.week.man)
        self.finds = False

    def command(self, *args: str, env: dict[str, str], **options) -> int:
        assert args == ("python3", "check.py")
        self.note("testing")
        assert reconciler.run(check=True) == 0
        for name in delivery.DOWNLOADS:
            store.save(store.ROOT / "site/dist/data" / name, {"file": name})
        page = f'<meta name="sbo-release" content="{env["SBO_RELEASE"]}">'.encode()
        self.live |= {f"/{p}/": page for p in ("ar", "en", "ar/compare", "en/compare")}
        return 0

    def tell(self, thread: str, message: str) -> None:
        self.note("review" if message == cycle.REVIEW else "notification")
        if message == cycle.REVIEW:
            self.week.write(store.DATA)

    def site(self, address: str, tries: int = 3) -> dict:
        self.note("verifying")
        return dict(status=200, proof=delivery.verify(self.live.__getitem__, delivery.fingerprint()))


@pytest.fixture
def outside(monkeypatch, box) -> Outside:
    """A checkout with one published week, pushed."""
    root = box / "checkout"
    for name, path in ("ROOT", root), ("DATA", root / "data"), ("STORE", root / "store"):
        monkeypatch.setattr(store, name, path)
    store.write(root / ".gitignore", b"store/\nsite/dist/\n")
    store.save(root / "site" / "launch.json", {"address": "https://example.invalid", "public": True})
    week = World(read(WEEK))
    week.write(store.DATA)
    reconciler.run(publish="all")
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(box / "origin")], check=True)
    for command in (
        "init -q -b main",
        "config user.name Test",
        "config user.email test@localhost",
        f"remote add origin {box / 'origin'}",
        "add .",
        "commit -q -m week",
        "push -q -u origin main",
    ):
        cycle.git(*command.split())
    return Outside(monkeypatch, week)


def state() -> dict:
    return store.load(store.STORE / "cycle.json")


def verified(**more) -> None:
    """The box as a finished cycle leaves it."""
    receipt = dict(release=delivery.fingerprint())
    done = dict(stage="idle", full=NOW, checked=NOW, verified=receipt)
    done |= {step: now() for step, now in cycle.BESIDE.items()}
    store.save(store.STORE / "cycle.json", done | more)


def test_only_one_process_can_publish(box):
    with cycle.exclusive(), pytest.raises(BlockingIOError), cycle.exclusive():
        pytest.fail("a second writer acquired the lock")


@pytest.mark.parametrize("stops", ["fetch", "testing", "deploying", "verifying", "notification"])
def test_a_new_week_resumes_after_an_interruption_without_a_second_review(outside, stops):
    outside.stops = stops
    with pytest.raises(RuntimeError, match=stops):
        cycle.run("test")
    assert state()["pending"] == NOW
    cycle.run("test")
    assert (state()["pending"], state()["stage"]) == (None, "idle")
    assert state()["verified"]["commit"] == cycle.git("rev-parse", "origin/main")
    assert store.data(f"reports/{NEXT}")["state"] == "published"
    assert outside.calls.count("review") == 1 and outside.calls.count("fetch") == 1 + (stops == "fetch")
    before = list(outside.calls)
    cycle.run("test")  # nothing new: the live release is proved again, and that is all
    assert outside.calls == [*before, "verifying"]


@pytest.mark.parametrize("corrected", [False, True])
def test_a_reissue_is_audited_but_only_changed_figures_repeat_the_summary(outside, corrected):
    def reissue():
        next(iter(outside.week.man.values()))["fetched_at"] = "2026-09-07T05:23:00Z"
        outside.week.source(read(WEEK, revenue=31 if corrected else 30), day=14)
        if corrected:
            outside.week.decisions = decided("corrections", "revenue", new=figure(31), date="2026-09-14")
        store.put("sources", outside.week.man)
        outside.finds = False

    outside.patch.setattr(outside, "fetch", reissue)
    outside.stops = "testing"
    with pytest.raises(RuntimeError, match="testing"):
        cycle.run("test")
    cycle.run("test")
    report = store.reports()[WEEK]
    assert report["revenue"]["value"] == (31 if corrected else 30) * 1_000_000
    assert "000000000002" in report["audited"]
    assert outside.calls.count("review") == outside.calls.count("deploying") == 1
    assert outside.calls.count("notification") == outside.extras.count("visits") == int(corrected)
    assert state()["stage"] == "idle"


@pytest.mark.parametrize("other_receipt", [False, True])
def test_a_late_deployment_needs_only_verification_if_the_exact_receipt_arrives(outside, other_receipt):
    late = iter([dict(status=200, mismatch="stale or incomplete sbo.json")] * 5)
    outside.patch.setattr(watch, "site_facts", lambda *a, **k: next(late, None) or outside.site(*a, **k))
    with pytest.raises(RuntimeError, match="Public release differs"):
        cycle.run("test")
    assert "notification" not in outside.calls
    if other_receipt:
        path = "/data/release.json"
        outside.live[path] = json.dumps(json.loads(outside.live[path]) | {"commit": "other"}).encode()
    cycle.run("test")
    assert outside.calls.count("testing") == outside.calls.count("deploying") == 1 + int(other_receipt)
    assert outside.calls.count("review") == outside.calls.count("notification") == 1
    assert state()["verified"]["commit"] == cycle.git("rev-parse", "HEAD")


def test_a_new_week_goes_live_with_its_posters_and_the_maintainer_is_told_what_readers_did(outside):
    cycle.run("test")
    assert outside.extras == ["posters", "upcoming", "visits"] and outside.calls.count("deploying") == 1
    assert set(store.data("posters")) == set(store.data("films"))
    assert cycle.git("status", "--porcelain", "--", "data") == ""
    cycle.run("test")  # every film has one: nobody is asked again
    assert outside.extras == ["posters", "upcoming", "visits"]
    outside.patch.setattr(fetcher, "now", lambda: "2026-09-21T06:00:00Z")
    outside.patch.setattr(outside, "fetch", lambda: None)
    cycle.run("test")  # a new calendar week with no report: only the coming films are read again
    assert outside.extras[3:] == ["upcoming"]


def test_a_week_is_published_when_every_step_beside_it_fails(outside):
    outside.broken = {*cycle.BESIDE, "visits"}
    cycle.run("test")
    assert state()["stage"] == "idle" and store.data(f"reports/{NEXT}")["state"] == "published"
    outside.broken = set()
    cycle.run("test")
    assert outside.extras == ["posters", "upcoming", "visits", "posters", "upcoming"]


def test_a_film_whose_poster_cannot_be_found_waits_for_the_next_report(outside):
    outside.patch.setattr(cycle, "extra", lambda step, key: not outside.extras.append(step))
    cycle.run("test")
    cycle.run("test")
    assert outside.extras.count("posters") == 1


def test_a_poster_a_person_hides_or_whose_film_is_gone_calls_the_finder(outside):
    store.put("posters", {film: {} for film in store.data("films")})
    asked = [cycle.posterless()]
    store.put("decisions", dict(posters={"x": dict(hide=True)}))
    asked.append(cycle.posterless())
    store.put("posters", store.data("posters") | {"a film that is gone": {}})
    assert len({*asked, cycle.posterless()}) == 3


def test_an_image_nobody_recognises_is_reviewed_three_times_a_month_whatever_else_is_listed(outside):
    """Listings that alternate do not reset the count."""
    outside.patch.setattr(cycle, "release", lambda *a: None)
    for turn in range(10):
        shown: dict[str, dict] = {f"url {turn % 2}": {}}
        outside.patch.setattr(
            outside, "fetch", lambda shown=shown: store.put("fetch", dict(unrecognised=shown))
        )
        cycle.run("test")
    assert outside.calls.count("review") == 6 and state()["stage"] == "held after three attempts"
    outside.patch.setattr(fetcher, "now", lambda: "2026-10-02T12:37:00Z")
    cycle.run("test")
    assert outside.calls.count("review") == 7


def test_a_new_cutter_calls_the_reviewer_though_the_old_ones_reviews_are_used_up(outside):
    """A design nobody knew used up its reviews within the hour; the change that measures it has to end the wait."""
    outside.patch.setattr(cycle, "release", lambda *a: None)
    outside.finds = False
    store.put("fetch", dict(unrecognised={"url": {}}))
    for _ in range(5):
        cycle.run("test")
    assert outside.calls.count("review") == 3
    outside.patch.setattr(extractor, "CROP_VERSION", extractor.CROP_VERSION + 1)
    cycle.run("test")
    assert outside.calls.count("review") == 4


def test_new_pipeline_code_starts_the_run_again_and_other_changes_do_not(outside, tmp_path):
    """The process holds the code it was started with, and would write data/ the old way for the rest of the run."""
    started: list = []
    outside.patch.setattr(cycle.os, "execvp", lambda program, args: started.append(args[4:6]))
    theirs = tmp_path / "theirs"
    subprocess.run(["git", "clone", "-q", store.ROOT.parent / "origin", theirs], check=True)
    for name, times in ("README.md", 0), ("pipeline/sbo/new.py", 1):
        store.write(theirs / name, b"")
        who = ["-c", "user.name=Test", "-c", "user.email=test@localhost"]
        for command in (["add", "."], [*who, "commit", "-qm", name], ["push", "-q"]):
            subprocess.run(["git", *command], cwd=theirs, check=True)
        cycle.sync()
        assert started == [["-m", "sbo.cycle"]] * times
        cycle.sync()  # nothing newer
        assert len(started) == times


@pytest.mark.parametrize("site", [dict(status=200, mismatch="bad CSV"), dict(status=404)])
@pytest.mark.parametrize("pending", [None, NOW], ids=["after a good release", "after one that failed"])
def test_a_site_that_is_not_the_verified_release_is_repaired_until_it_is(outside, site, pending):
    outside.finds = False
    verified(pending=pending)
    outside.patch.setattr(watch, "site_facts", lambda *a, **k: site)
    outside.stops = "testing"
    for _ in range(2):
        outside.calls.clear()
        with pytest.raises(RuntimeError, match="testing"):
            cycle.run("test")


def test_a_host_that_shows_a_release_late_is_waited_for(outside):
    answers = iter([dict(status=200, mismatch="stale or incomplete sbo.json")] * 4)
    shown = outside.site
    outside.patch.setattr(watch, "site_facts", lambda *a, **k: next(answers, None) or shown(*a, **k))
    cycle.run("test")
    assert state()["stage"] == "idle" and outside.calls.count("deploying") == 1


def test_a_site_that_does_not_answer_proves_nothing(outside):
    outside.finds = False
    outside.patch.setattr(watch, "site_facts", lambda *a, **k: dict(status=None))
    verified()
    cycle.run("test")
    assert outside.calls == [] and state()["stage"] == "idle"
    verified(pending=NOW)
    with pytest.raises(RuntimeError, match="Cannot acknowledge an unverified release"):
        cycle.run("test")


def test_a_release_carries_report_data_only(outside):
    (store.ROOT / "site" / "page.txt").write_text("someone's work")
    with pytest.raises(RuntimeError, match="only report data changing"):
        cycle.run("test")
    with pytest.raises(RuntimeError, match="changes outside data"):
        cycle.release({})
    assert "deploying" not in outside.calls


FABLE = "claude-fable-5-2"


@pytest.mark.parametrize(
    "provider, model, busy, takes",
    [
        ("pi", f"one/{FABLE}", {}, True),
        ("pi", f"two/{FABLE}", {}, True),
        ("other", f"one/{FABLE}", {}, False),
        ("pi", "one/claude-opus-5-5", {}, False),
        ("pi", f"one/{FABLE}", dict(activeRunId="x"), False),
        ("pi", f"one/{FABLE}", dict(pendingRequestCount=1), False),
    ],
)
def test_the_reviewer_is_an_idle_thread_that_the_settings_name(monkeypatch, provider, model, busy, takes):
    shown = dict(activeRunId=None, pendingRequestCount=0, providerInstanceId=provider, model=model) | busy
    named = [["pi", f"one/{FABLE}"], ["pi", f"two/{FABLE}"]]
    monkeypatch.setattr(settings, "setting", dict(reviewers=named).__getitem__)
    monkeypatch.setattr(cycle.subprocess, "check_output", lambda *a, **k: json.dumps(dict(thread=shown)))
    if takes:
        cycle.ready("t")
    else:
        with pytest.raises(RuntimeError, match="busy or its provider changed"):
            cycle.ready("t")
