"""May this state be merged? It is compared with the reports as last merged (data/reports/ at a git ref)."""

from __future__ import annotations

import json
import subprocess

from . import store
from .reconciler import live, move, value_of
from .report import fields_of, not_ready, unwitnessed


def changes(end: str, old: dict, new: dict, log: list[dict]) -> list[str]:
    """What differs between a published report as merged and as proposed, without a correction that says so."""
    why = [
        f"{end}: the published week's {k} changed from {old.get(k)} to {new.get(k)}"
        for k in ("start", "month", "ordinal")
        if old.get(k) != new.get(k)
    ]
    # the latest entry alone: an older one for the same path explains an older change, not this one
    latest = {c["path"]: c for c in log if c["report"] == end}
    now = {path: value_of(holder[key]) for path, holder, key in fields_of(new)}
    for path, holder, key in fields_of(old):
        was, c = value_of(holder[key]), latest.get(path)
        if path in now and was != now[path] and not (c and move(c) == move(dict(old=was, new=now[path]))):
            said = f"the published value changed from {was['value']} to {now[path]['value']}"
            why.append(f"{end} {path}: {said} with no correction entry")
    stood = {e["rank"]: e for e in old["entries"]}
    for e in new["entries"]:
        was, c = stood.get(e["rank"], {}), latest.get(f"entries/{e['rank']}/film")
        moved = c and (c["old"]["value"], c["new"]["value"]) == (was["run_id"], e["run_id"])
        if (was.get("film_id"), was.get("run_id")) != (e["film_id"], e["run_id"]) and not moved:
            why.append(f"{end} rank {e['rank']}: the published film or run changed")
    return why


def reasons(base: dict[str, dict], reports: dict[str, dict], review: dict, log: list[dict]) -> list[str]:
    """Why this state may not be merged. An empty answer is a pass.

    A report is complete and audited when it is published (an open flag is allowed), after every older one; and a
    published value differs from the merged one only where the corrections log says so. One that was live already
    stands as it was while a new image of it waits (`reconcile`), and an older report may arrive late: neither holds
    the others back.
    """
    now_live, was_live = live(reports), live(base)
    why = [
        f"{end} is published and may not be: {said}"
        for end in now_live
        if (said := not_ready(reports[end])) and (end not in was_live or said != unwitnessed(reports[end]))
    ]
    if review["held"] and set(now_live) - set(was_live):
        said = "source(s) could not be placed in a report week; nothing new is published until they are"
        why.append(f"{len(review['held'])} {said}")
    if draft := min(reports.keys() - set(now_live), default=None):
        ahead = [end for end in now_live if end > draft and end not in was_live]
        why += [f"{end} is published ahead of the draft {draft}" for end in ahead]
    for end in was_live:
        if end in now_live:
            why += changes(end, base[end], reports[end], log)
        else:
            why.append(f"{end} was published and is no longer")
    return why


def run(base: str) -> int:
    try:  # an unreadable base would compare with nothing, and so pass everything
        store.git("rev-parse", "--verify", "--quiet", f"{base}^{{commit}}")
    except subprocess.CalledProcessError:
        print(f"gate: no commit {base} in this checkout to compare with; fetch it or name another base")
        return 2
    folder = f"{base}:data/reports"
    names = [
        n for n in store.git("ls-tree", "--name-only", folder, check=False).split() if n.endswith(".json")
    ]
    merged = {n[:-5]: json.loads(store.git("show", f"{folder}/{n}")) for n in names}
    reports, review = store.reports(), store.data("review", {"held": []})
    why = reasons(merged, reports, review, store.data("corrections", []))
    for line in why:
        print(line)
    verdict = f"{len(why)} reason(s) not to merge" if why else "pass"
    print(f"gate: {verdict} ({len(live(reports))} published, base {base} holds {len(merged)})")
    return 1 if why else 0
