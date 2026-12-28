"""One writer from listing to verified release. The timer retries from the checkout and durable receipt."""

from __future__ import annotations

import argparse
import datetime as dt
import fcntl
import json
import os
import subprocess
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager

from . import delivery, extractor, fetcher, reconciler, settings, store, watch
from .layout import LAYOUTS
from .report import fields_of, not_ready
from .store import git

REVIEW = (
    "SBO automatic review. Read docs/weekly-run.md. Review unrecognised listings per step 1 and do steps 2 through 5 in the production checkout. "
    "The service owns the lock, fetch, publication, tests, commit, push and deployment. Do none of those. "
    "Use only the approved project keys. Complete and settle the blind audit child here. "
    "Report proposed weeks, new flags and held sources, without claiming the release is live. "
    "For an unchanged reissue with no new concerns, give only one line naming the week and what changed."
)
DELIVERED = (
    "SBO delivery verified. Read store/cycle.json, the latest data/review.json and published week. "
    "Give step 7 of docs/weekly-run.md only. Do not rerun or edit anything."
)
CLOUDFLARE, TMDB = "CLOUDFLARE_API_TOKEN", "TMDB_KEY"
TRIES = 3  # reviews of one set of evidence in a month


def command(*args: str, folder: str = "", env: dict | None = None, allow: tuple[int, ...] = ()) -> int:
    result = subprocess.run(args, cwd=store.ROOT / folder, env=os.environ | (env or {}))
    if result.returncode not in allow:
        result.check_returncode()
    return result.returncode


def cloud(*args: str, folder: str, allow: tuple[int, ...] = (), key: str = CLOUDFLARE) -> int:
    """A command given one key."""
    return command(*settings.with_keys([key], list(args)), folder=folder, allow=allow)


@contextmanager
def exclusive() -> Iterator[None]:
    store.STORE.mkdir(parents=True, exist_ok=True)
    with (store.STORE / "cycle.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def not_reports() -> set[str]:
    return set(store.data("decisions").get("not_reports", {}))


def changed() -> bool:
    """Catch new URLs on either page without asking a model. The daily fetch also checks revisions."""
    pages, _, other = fetcher.listed(fetcher._context())
    known = {u for s in store.manifest().values() for u in s["urls"]}
    return bool(pages.keys() - known or other - known - not_reports())


def unknown() -> list[str]:
    return sorted(set(store.data("fetch").get("unrecognised", {})) - not_reports())


def waiting() -> bool:
    reports = store.reports().values()
    covered = {s["sha256"] for r in reports for s in r["sources"]}
    return bool(
        unknown()
        or store.data("review").get("held")
        or store.manifest().keys() - covered
        or any(map(extractor.unfinished, reconciler.reads_on_disk().values()))
        or any(r["state"] != "published" or not_ready(r) for r in reports)
    )


def published_values() -> str:
    """Keep notification decisions independent of the images, checks and other evidence behind each value."""
    reports = store.reports()
    values = {}
    for end in reconciler.live(reports):
        report = reports[end]
        values[end] = {
            "week": [report[k] for k in ("start", "month", "ordinal")],
            "runs": [(e["rank"], e["film_id"], e["run_id"]) for e in report["entries"]],
            "fields": {path: reconciler.value_of(row[key]) for path, row, key in fields_of(report)},
        }
    return store.sha256(store.dumps(values).encode())


def ready(thread: str) -> None:
    shown = subprocess.check_output(
        ["t3", "thread", "show", thread, "--json", "--messages", "0"], text=True, timeout=30
    )
    info = json.loads(shown)["thread"]
    ours = [info["providerInstanceId"], info["model"]] in settings.setting("reviewers")
    if info["activeRunId"] or info["pendingRequestCount"] or not ours:
        raise RuntimeError("The dedicated reviewer is busy or its provider changed")


def tell(thread: str, message: str) -> None:
    ready(thread)
    command("t3", "thread", "send", "--wait", thread, message)


def stage(state: dict, name: str, **extra) -> None:
    state.update(stage=name, **extra)
    store.save(store.STORE / "cycle.json", state)
    print(f"cycle: {name}", flush=True)


def extra(step: str, key: str) -> bool:
    """A step the report does not wait for: when it fails, the log says so and the week is published without it."""
    try:
        cloud("uv", "run", "--frozen", "python", "-m", "sbo", step, folder="pipeline", key=key)
    except (subprocess.SubprocessError, OSError) as error:
        print(f"cycle: {step} failed, and the run goes on: {error}", flush=True)
        return False
    return True


def posterless() -> str:
    """The films with no poster and the posters with no film, the newest report, what a person decided on posters, and
    where each design prints them: when any of these changes, the finder looks again."""
    seen, chosen = store.reports(), store.data("decisions").get("posters", {})
    films = {e["film_id"] for r in seen.values() for e in r["entries"]} ^ store.data("posters").keys()
    return store.sha256(store.dumps([sorted(films), max(seen, default=""), chosen, repr(LAYOUTS)]).encode())


def coming_week() -> str:
    """The newest report and the calendar week: the coming films are read again when either changes."""
    year, week, _ = dt.date.fromisoformat(fetcher.now()[:10]).isocalendar()
    return f"{max(store.reports(), default='')} {year}-W{week}"


# a step beside the reports: what it last ran for, compared with what it would run for now
BESIDE = {"posters": posterless, "upcoming": coming_week}


def due(state: dict) -> list[str]:
    return [step for step, now in BESIDE.items() if state.get(step) != now()]


def outside_data() -> str:
    return git("status", "--porcelain", "--", ".", ":!data")


def sync() -> None:
    if git("branch", "--show-current") != "main" or outside_data():
        raise RuntimeError("Expected main with only report data changing")
    before = git("rev-parse", "HEAD")
    git("pull", "--rebase", "--autostash", "origin", "main")
    if git("diff", "--name-only", before, "HEAD", "--", "pipeline"):
        restart()


def restart() -> None:
    """Begin again with the code just pulled: this process still holds the old, and would write data/ its way. The
    lock is let go with the old process image, and what is pending is on disk."""
    print("cycle: new pipeline code, starting again", flush=True)
    os.execvp("uv", ["uv", "run", "--frozen", "python", "-m", "sbo.cycle", *sys.argv[1:]])


def release(state: dict, force: bool = False) -> None:
    """Never push an untested candidate. A failed push is retried from its commit, after a fresh check."""
    if outside_data():
        raise RuntimeError("Release contains changes outside data")
    base = git("rev-parse", "origin/main")
    if git("status", "--porcelain", "--", "data"):
        git("add", "--", "data")
        git("commit", "-m", "Update Commission reports and their verification records", "--", "data")
    commit = git("rev-parse", "HEAD")
    if git("merge-base", base, commit) != base:
        raise RuntimeError("Base moved before the check. Resync on the next cycle.")
    digest = delivery.fingerprint()
    deploy = force or state.get("verified", {}).get("release") != digest
    if not deploy and commit == base:
        return
    stage(state, "testing", candidate=commit)
    env = {"SBO_RELEASE": digest, "SBO_GATE_BASE": base, "SBO_TEST_WORKERS": "2"}
    command("python3", "check.py", env=env)
    if git("status", "--porcelain") or git("rev-parse", "HEAD") != commit or delivery.fingerprint() != digest:
        raise RuntimeError("Build inputs changed during verification")
    git("fetch", "origin", "main")
    if git("rev-parse", "origin/main") != base:
        raise RuntimeError("Main moved during verification. Rebuild on the next run.")
    if commit != base:
        stage(state, "pushing")
        git("push", "origin", "HEAD:main")
    if not deploy:
        return
    proof = delivery.stamp(store.ROOT / "site/dist", digest, commit)
    stage(state, "deploying", candidate=commit, expected=None)
    cloud("pnpm", "exec", "wrangler", "deploy", folder="site")
    stage(state, "verifying", expected=proof)
    for pause in (0, 5, 15, 30, 60):  # the host can serve an old file beside new pages for a minute
        time.sleep(pause)
        if confirm(state, watch.site_facts(watch.launch()["address"], tries=1)):
            return
    raise RuntimeError("Public release differs from the tested candidate")


def confirm(state: dict, site: dict) -> bool:
    """The exact receipt of the tested build can arrive after the first verification window."""
    expected = state.get("expected")
    if not expected or site.get("proof") != expected:
        return False
    stage(state, "verified", verified=expected, verified_at=fetcher.now(), expected=None)
    return True


def deploy_only() -> None:
    """A reviewed code-only rollout, asked for by hand: the same lock, check and proof, with nothing outstanding."""
    with exclusive():
        state = store.load(store.STORE / "cycle.json", {})
        sync()
        if state.get("pending") or waiting() or git("status", "--porcelain"):
            raise RuntimeError("Resolve the outstanding cycle before manual deployment")
        changed()
        stage(state, "manual release", pending=fetcher.now(), checked=fetcher.now())
        release(state, True)
        stage(state, "idle", pending=None, full=watch.last_check(store.manifest()) or "")


def broken_site(state: dict) -> bool:
    """Is the live site no longer the release its receipt proves? One that does not answer proves nothing."""
    proof = state.get("verified")
    if not proof and not state.get("expected"):
        return False
    site = watch.site_facts(watch.launch()["address"])
    if confirm(state, site):
        return False
    status = site.get("status")
    if status not in {200, 404, 410} and state.get("pending"):
        raise RuntimeError("Cannot acknowledge an unverified release")
    return status in {404, 410} or (status == 200 and site.get("proof") != proof)


def reviewed(state: dict, thread: str, month: str) -> bool:
    """Have the evidence reviewed, unless this same set already had its TRIES reviews this month."""
    # every set of the month is remembered, including old links that disappear and return. A new cutter is new
    # evidence: an image it was made for may have had its reviews while its design was unknown
    evidence = [sorted(store.manifest()), unknown(), extractor.CROP_VERSION]
    key = store.sha256(store.dumps(evidence).encode())
    if state.get("month") != month:
        state.update(month=month, reviews={})
    attempts = state["reviews"]
    if attempts.get(key, 0) >= TRIES:
        return False
    attempts[key] = attempts.get(key, 0) + 1
    stage(state, "review", review_due=True, notify=True)
    tell(thread, REVIEW)
    ready(thread)
    state["review_due"] = False
    return True


def run(thread: str) -> None:
    with exclusive():
        state = store.load(store.STORE / "cycle.json", {})
        if state.get("stage") in {"review", "notification"} or state.get("review_due"):
            ready(thread)
        stage(state, "discovery")
        found, now = changed(), fetcher.now()
        full = state.get("full")
        daily = not full or watch.hours_since(full, dt.datetime.fromisoformat(now)) >= 24
        stage(state, "checked", checked=now)
        git("fetch", "origin", "main")
        repair = broken_site(state)
        if not (
            repair
            or found
            or daily
            or state.get("pending")
            or waiting()
            or git("status", "--porcelain", "--", "data")
            or git("rev-parse", "HEAD") != git("rev-parse", "origin/main")
            or state.get("verified", {}).get("release") != delivery.fingerprint()
            or due(state)
        ):
            stage(state, "idle")
            return
        if not state.get("pending"):
            state["before_review"] = published_values()
        stage(state, "sync", pending=state.get("pending") or now)
        sync()
        if found or daily or state.get("fetch_failed"):
            stage(state, "fetch", fetch_failed=True)
            fetch = ("uv", "run", "--frozen", "python", "-m", "sbo", "fetch")
            stuck = cloud(*fetch, folder="pipeline", allow=(3,)) == 3
            stage(state, "fetched", full=now, fetch_failed=stuck)
        reconciler.run()
        exhausted = (waiting() or bool(state.get("review_due"))) and not reviewed(state, thread, now[:7])
        stage(state, "replay")
        reconciler.run(publish="all")
        for step in due(state):
            if extra(step, TMDB):
                state[step] = BESIDE[step]()
        release(state, repair)
        if exhausted or waiting() or state.get("fetch_failed"):
            stage(state, "held after three attempts" if exhausted else "waiting for evidence")
            return
        if state.get("notify") and state.get("before_review") != published_values():
            stage(state, "notification")
            extra("visits", CLOUDFLARE)
            tell(thread, DELIVERED)
        stage(state, "idle", pending=None, notify=False, before_review=None, expected=None)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--deploy-only", action="store_true")
    if parser.parse_args().deploy_only:
        deploy_only()
    else:
        run(os.environ["SBO_REVIEW_THREAD"])
