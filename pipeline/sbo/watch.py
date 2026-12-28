"""Is the unattended run keeping the site up to date? One line per fault, exit 1 if any.

A ten-minute Linux timer of its own runs this, and the box's monitoring raises the alarm when it fails. A fault is something broken
that someone must repair; a note is worth a look. During a release the watch names the pending stage, and one hour
after discovery the last verified version is no longer an acceptable substitute.
"""

from __future__ import annotations

import datetime as dt
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator

from . import delivery, spend, store

CHECK_HOURS = 30  # a check stamp, or an address in fetch.json, older than this means a daily fetch was missed
UNFINISHED_HOURS = 30  # an image fetched this long ago belongs to a published report by now
PUSH_HOURS = 4  # data changed on this box and not on GitHub for this long: the run stopped half way
QUIET_DAYS = 16  # two weekly reports missed: a note, since the Commission has paused for up to five weeks
COMING_DAYS = 10  # the films to come are read again every calendar week
EXPIRY_NOTE_DAYS = 14  # a note this many days before a date
EXPIRY_RENEW_DAYS = 3  # and turns critical this many days before: a renew: line, never a fault of the run


def launch() -> dict:
    """site/launch.json: the site's address and whether it is public."""
    return store.load(store.ROOT / "site" / "launch.json")


def hours_since(stamp: str, now: dt.datetime) -> float:
    return (now - dt.datetime.fromisoformat(stamp)).total_seconds() / 3600


def _ago(hours: float) -> str:
    return f"{hours:.0f} hours" if hours < 48 else f"{hours / 24:.0f} days"


def last_check(man: dict) -> str | None:
    return max((s["last_checked"] for s in man.values() if s.get("last_checked")), default=None)


def listing_faults(now: dt.datetime, man: dict, failing: dict, unrecognised: dict) -> Iterator[str]:
    """The Commission's pages: were they checked, and is every listed image either held or explained?"""
    last = last_check(man)
    if not last:
        yield "The Commission's pages have never been checked: the manifest holds no check date."
    elif (hours := hours_since(last, now)) > CHECK_HOURS:
        yield (
            f"The daily run has not checked the Commission's pages for {_ago(hours)} (last: {last}). "
            "Either the run did not start, or the fetch failed: the Commission's page did not answer or changed its shape."
        )
    for known, line in (
        (
            failing,
            "The Commission's page lists {name} and it has not downloaded for {ago} ({why}). "
            "The newest report may be stuck behind it.",
        ),
        (
            unrecognised,
            "The Commission's page has listed {name} for {ago}, and the fetch does not take it for a report ({url}). "
            "Look at it: if it is not a report, record it under not_reports in data/decisions.json; if it is, the fetch "
            "is missing it, and the fetcher must learn its address.",
        ),
    ):
        for url, f in sorted(known.items()):
            if (hours := hours_since(f["since"], now)) > CHECK_HOURS:
                name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
                yield line.format(name=name, ago=_ago(hours), url=url, why=f.get("why"))


def work_faults(
    now: dt.datetime, man: dict, reports: list[dict], held: list[dict], git: dict
) -> Iterator[str]:
    """This box: is everything fetched also published, committed and pushed?"""
    published = {s["sha256"] for r in reports if r["state"] == "published" for s in r["sources"]}
    late = sorted(
        (s["fetched_at"], s["name"])
        for sha, s in man.items()
        if sha not in published
        and s.get("fetched_at")
        and hours_since(s["fetched_at"], now) > UNFINISHED_HOURS
    )
    if late:
        (fetched, name), why = late[0], {h["name"]: f": {h['reason']}" for h in held}
        yield (
            f"{len(late)} report image(s) were fetched and are still not published, the oldest "
            f"{_ago(hours_since(fetched, now))} ago ({name}{why.get(name, '')}). The run stopped before publishing."
        )
    for key, what in (
        ("dirty_hours", "changed on this box and not committed"),
        ("unpushed_hours", "committed on this box and not pushed to GitHub"),
    ):
        if (git.get(key) or 0) > PUSH_HOURS:
            yield f"Work is {what} for {_ago(git[key])}: a run stopped half way."


def site_faults(site: dict, public: bool, ends: list[str]) -> Iterator[str]:
    """The site, as `site_facts` found it: does it answer whom it should, with the reports this box published?"""
    status, shown = site.get("status"), (site.get("through"), site.get("reports"))
    walled = status in (301, 302, 303, 307) and "cloudflareaccess.com" in (site.get("location") or "")
    if status is None:
        yield f"The site does not answer: {site.get('error', 'no answer')}."
    elif not public and status == 200:
        yield (
            "The site is open to everyone, and site/launch.json says it is private: "
            "the sign-in wall (Cloudflare Access) is not in front of it."
        )
    elif not public and not walled:
        yield f"The site answered {status} instead of the sign-in wall's redirect."
    elif public and status != 200:
        yield f"The site answered {status}: visitors do not get the pages."
    elif public and ends and shown != (ends[-1], len(ends)):
        yield (
            f"The site shows {shown[1]} reports through {shown[0]}; the data holds {len(ends)} through {ends[-1]}. "
            "The deploy did not happen."
        )
    if site.get("mismatch"):
        yield f"The deploy did not happen as expected: {site['mismatch']}."


def expiring(today: dt.date, expiries: list[dict]) -> tuple[list[str], list[str]]:
    """(renewals due, notes) for the dated things that end soon or have ended: ops/expiries.json holds those of the
    project, store/expiries.json those of one installation, such as its keys."""
    due: list[str] = []
    notes: list[str] = []
    for e in expiries:
        days = (dt.date.fromisoformat(e["ends"]) - today).days
        span = f"{abs(days)} day{'s' if abs(days) != 1 else ''}"
        when = "today" if days == 0 else f"in {span}" if days > 0 else f"{span} ago"
        line = f"{e['name']}: end date {e['ends']} ({when}), renewed by {e['by']}. {e['renew']}"
        if days <= EXPIRY_NOTE_DAYS:
            (due if days <= EXPIRY_RENEW_DAYS else notes).append(line)
    return due, notes


def git_facts(now: dt.datetime) -> dict:
    """How long data/ has carried uncommitted changes and how long commits have waited for a push, in hours or None."""
    out: dict = {"dirty_hours": None, "unpushed_hours": None}
    dirty = [line[3:].strip('"') for line in _git("status", "--porcelain", "--", "data")]
    times = [(store.ROOT / p).stat().st_mtime for p in dirty if (store.ROOT / p).exists()]
    if dirty:
        out["dirty_hours"] = (now.timestamp() - min(times)) / 3600 if times else 0.0
    _git("fetch", "-q", "origin", "main")  # no network: the last known state stands
    if ahead := _git("log", "origin/main..HEAD", "--format=%ct"):
        out["unpushed_hours"] = (now.timestamp() - min(map(int, ahead))) / 3600
    return out


def _git(*args: str) -> list[str]:
    return store.git(*args, check=False).splitlines()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def site_facts(address: str, tries: int = 3, *, wanted: str | None = None) -> dict:
    """What the live site answers: {status, reports, through} and its `proof`, or the `mismatch` with the requested
    release (the checkout by default). It reads the actual files back, so same-week corrections and all the pages count."""
    opener = urllib.request.build_opener(_NoRedirect)
    headers = {"User-Agent": "sbo-watch", "Cache-Control": "no-cache"}

    def get(path: str) -> bytes:
        request = urllib.request.Request(address.rstrip("/") + path, headers=headers)
        with opener.open(request, timeout=20) as response:
            return response.read()

    err = "no answer"
    for attempt in range(1, tries + 1):
        try:
            raw = get("/data/sbo.json")
            ends = sorted(r["end_date"] for r in json.loads(raw)["reports"])
            facts = dict(status=200, reports=len(ends), through=ends[-1] if ends else None)

            def reread(path: str, raw: bytes = raw) -> bytes:
                return raw if path == "/data/sbo.json" else get(path)

            try:
                proof = delivery.verify(reread, wanted or delivery.fingerprint())
            except (urllib.error.HTTPError, ValueError, KeyError) as e:
                if isinstance(e, urllib.error.HTTPError) and e.code != 404:
                    raise
                return facts | {"mismatch": str(e)}
            return facts | {"proof": proof}
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code not in (408, 429):
                return dict(status=e.code, location=e.headers.get("Location"))
            err = f"it answered {e.code}"
        except (OSError, ValueError, KeyError) as e:
            err = str(e)
        time.sleep(3 * attempt)
    return dict(status=None, error=err)


def cycle_faults(now: dt.datetime, state: dict, site: dict) -> Iterator[str]:
    """store/cycle.json: is the publishing cycle checking the listings, and did its last release land?"""
    pending, verified = state.get("pending"), state.get("verified")
    if state and (not state.get("checked") or hours_since(state["checked"], now) > 1):
        yield "Discovery has not checked both listings within the last hour."
    if pending and hours_since(pending, now) > 1:
        yield f"Release pending since {pending} at {state.get('stage')}."
    if verified and site.get("proof") and verified != site["proof"] and not pending:
        yield "The public release differs from the recorded deployment receipt."


def coming_faults(now: dt.datetime, checked: str | None) -> Iterator[str]:
    """data/upcoming.json: a list that cannot be read stays as it was, so its age is what shows the failure."""
    if checked and (days := (now.date() - dt.date.fromisoformat(checked)).days) > COMING_DAYS:
        yield f"The cinemas' lists of films to come were last read {days} days ago ({checked})."


def run(now: str | None = None) -> int:
    return judge(dt.datetime.fromisoformat(now) if now else dt.datetime.now(dt.UTC))


def judge(now: dt.datetime) -> int:
    to, man, reports = launch(), store.manifest(), list(store.reports().values())
    ends = [r["end_date"] for r in reports if r["state"] == "published"]
    state = store.load(store.STORE / "cycle.json", {})
    # A pull can change the checkout before the publisher has even seen it.
    wanted = None if state.get("pending") else state.get("verified", {}).get("release")
    site = site_facts(to["address"], wanted=wanted)
    fetched, decided = store.data("fetch"), store.data("decisions").get("not_reports", {})
    unrecognised = {u: f for u, f in fetched.get("unrecognised", {}).items() if u not in decided}
    held = store.data("review", {"held": []})["held"]
    out = [
        *listing_faults(now, man, fetched.get("failing", {}), unrecognised),
        *work_faults(now, man, reports, held, git_facts(now)),
        *site_faults(site, to["public"], ends),
    ]
    pending = state.get("pending")
    if pending and hours_since(pending, now) <= 1:
        # The previous good version stays up until the new one passes. Never call the candidate live.
        out = [fault for fault in out if "The deploy did not happen" not in fault]
    out += cycle_faults(now, state, site)
    out += coming_faults(now, store.data("upcoming").get("checked"))
    dated = [
        *store.load(store.ROOT / "ops" / "expiries.json"),
        *store.load(store.STORE / "expiries.json", []),
    ]
    renew, notes = expiring(now.date(), dated)
    if ends and (quiet := (now.date() - dt.date.fromisoformat(ends[-1])).days) > QUIET_DAYS:
        notes.insert(
            0,
            f"No report newer than the week ending {ends[-1]} ({quiet} days). The Commission has paused before; "
            "open its page and see whether a newer report is shown that the fetch does not find.",
        )
    for kind, lines in ("FAULT", out), ("renew", renew), ("note", notes):
        for line in lines:
            print(f"{kind}: {line}")

    due = f"; {len(renew)} renewal{' is' if len(renew) == 1 else 's are'} due" if renew else ""
    if out:
        verdict = f"{len(out)} fault(s){due}"
    elif pending:
        verdict = f"pending at {state.get('stage')} since {pending}"
    else:
        verdict = f"the run is fine{due}" if renew else "all good"
    paid = spend.spent(now)
    print(
        f"watch: {verdict} (pages last checked {state.get('checked') or last_check(man) or 'never'}; "
        f"{len(ends)} locally published reports through {ends[-1] if ends else 'none'}; "
        f"the site is {'public' if to['public'] else 'private'} and answered {site.get('status')}; "
        f"live {site.get('reports', 'unknown')} through {site.get('through') or 'unknown'}"
        + (f"; the paid reads spent ${paid:.2f} of ${spend.CAP_USD:.0f} this month" if paid else "")
        + ")"
    )
    return 1 if out else 0
