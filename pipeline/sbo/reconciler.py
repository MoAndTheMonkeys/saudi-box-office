"""Reconciler: from raw reads and review decisions to report files, film files and the list of open flags.

`reconcile` is pure: no network, no clock. It replays every report in date order on every run, so the same inputs
always give the same bytes. What a report says is built in report.py, its films in films.py, its prices in prices.py.

What publishes a report (docs/adr/0005): it is complete, and an independent reader that never saw our reads has
transcribed each of its images (data/audits/). An open flag does not hold a report back: the number is published as
not verified, and the site marks it with the reason. A published figure never changes on its own: when a replay gives
another value, the published one stays until decisions["corrections"] records the old value, the new one, the date
and the reason.
"""

from __future__ import annotations

import datetime as dt
import re
from collections import Counter
from collections.abc import Collection
from copy import deepcopy
from typing import Any

from . import prices, store
from .extractor import ROLES, old_cut
from .figures import FIRST_WEEK_END, label_month
from .films import assign
from .report import build_report, fields_of, not_ready, source_week, unwitnessed
from .transcription import complete


def value_of(f: dict) -> dict:
    return dict(value=f.get("value"), precision=f.get("precision"))


def flag(end: str, path: str, kind: str, message: str, **more) -> dict:
    return dict(report=end, path=path, kind=kind, message=message) | more


def film_corrections(published: dict, reports: dict, corrections: dict) -> list[dict]:
    """The published entries a correction moved to another film or run."""
    out = []
    for end, old in published.items():
        now = {e["rank"]: e for e in reports[end]["entries"]} if end in reports else {}
        for e in old.get("entries", []):
            path = f"entries/{e['rank']}/film"
            d, new = corrections.get(f"{end}/{path}"), now.get(e["rank"])
            if d and new and d.get("old") == e["run_id"] != new["run_id"]:
                moved = {k: dict(value=x["run_id"], precision=None) for k, x in (("old", e), ("new", new))}
                out.append(dict(report=end, path=path, date=d["date"], reason=d["reason"]) | moved)
    return out


def unsettled_identities(published: dict, reports: dict, pinned: dict, identity: dict) -> None:
    """Keep the question of which film a reader saw open on a published entry until a decision agrees with where the
    entry stands: pinning fixes an assignment, not the question."""
    for end, old in published.items():
        open_here = [c for c in old.get("checks", []) if (c["rule"], c["status"]) == ("identity", "flagged")]
        for check in open_here if end in reports else []:
            key = f"{end}/{check['path'].split('/')[1]}"
            if key not in pinned:
                continue
            fid, run = pinned[key]
            earlier = {
                e["run_id"]
                for date, r in published.items()
                if date < end
                for e in r["entries"]
                if e["film_id"] == fid
            }
            stands = "existing" if run in earlier else "new_run" if earlier else "new_film"
            d = identity.get(key, {})
            if d.get("choice") != stands or d.get("film", fid) != fid:
                reports[end]["checks"].append(check)


def protect(end: str, old: dict, new: dict, decided: dict) -> tuple[list[dict], list[dict]]:
    """Put a published report's figures back where the replay gives others: (open flags, corrections applied)."""
    flags, moves = [], []
    was = {path: holder[key] for path, holder, key in fields_of(old)}
    for path, holder, key in fields_of(new):
        before, now = was.get(path), holder[key]
        if before is None:
            continue
        doubted, old_value, new_value = now["status"] == "flagged", value_of(before), value_of(now)
        if doubted and before["status"] == "flagged":  # not verified then nor now: its flag is raised below
            ours = ("value", "precision", "chosen")
            holder[key] = {k: v for k, v in now.items() if k not in ours}
            holder[key] |= {k: before[k] for k in ours if k in before}
            holder[key]["printed"] = now["printed"] | before["printed"]
        elif doubted:
            holder[key] = before
            said = f"published as {old_value['value']}; a new reading is in doubt: {now['note']}"
            flags.append(flag(end, path, "value", said, readings=now["readings"]))
        elif old_value != new_value:
            d = decided.get(f"{end}/{path}")
            if d and d.get("new") == new_value and d.get("old", old_value) == old_value:
                change = {
                    k: v | dict(printed=f["printed"], chosen=f["chosen"])
                    for k, v, f in (("old", old_value, before), ("new", new_value, now))
                }
                moves.append(dict(report=end, path=path, date=d["date"], reason=d["reason"]) | change)
                continue
            holder[key] = before
            said = (
                f"published as {old_value['value']}; the sources now give {new_value['value']}. "
                'It changes only through an entry under "corrections" in data/decisions.json: the new '
                "value, the date and the reason"
            )
            flags.append(flag(end, path, "correction", said, new=new_value))
    for e in new["entries"]:
        more, moved = protect_titles(end, old, new, e, decided)
        flags += more
        moves += moved
    return flags, moves


def protect_titles(
    end: str, old: dict, new: dict, entry: dict, decided: dict
) -> tuple[list[dict], list[dict]]:
    """Put back what an edition's title was published as, where a new reading or a new image of that edition gives
    another: the film is named from what every edition prints, not from the chosen one alone."""
    path, title = f"entries/{entry['rank']}/title", entry["title"]
    before = next((e["title"] for e in old["entries"] if e["rank"] == entry["rank"]), title)
    lang = {s["id"]: s["lang"] for s in [*old["sources"], *new["sources"]]}
    was = {lang[s]: text for s, text in sorted(before["printed"].items())}
    known = {(lang[s], text) for s, text in before["printed"].items()}
    # the chosen edition's title is the field's own value, which `protect` has just settled
    other = {
        s: text
        for s, text in title["printed"].items()
        if s != title["chosen"] and lang[s] in was and (lang[s], text) not in known
    }
    if not other:
        return [], []
    published = {s: was[lang[s]] for s in other}
    d = decided.get(f"{end}/{path}")
    if d and d.get("new") == other:
        change = {
            side: dict(
                value=" / ".join(printed.values()), precision=None, printed=printed, chosen=min(printed)
            )
            for side, printed in (("old", published), ("new", other))
        }
        return [], [dict(report=end, path=path, date=d["date"], reason=d["reason"]) | change]
    entry["title"] = title | dict(printed=title["printed"] | published)
    said = (
        f"published as printed in {published}; the sources now give {other}. It changes only through an entry under "
        '"corrections" in data/decisions.json: these new titles as "new", the date and the reason'
    )
    return [flag(end, path, "correction", said, new=other)], []


def standing(old: dict, new: dict | None) -> dict:
    """A published report as it was published, while a new image of it lacks a whole read or an audit: every figure,
    title and mark. Only its list of images is new, so that the missing audit is asked for."""
    if new is None:
        return dict(old)
    audited = {
        s: who for s, who in new["audited"].items() if {f"{s}.{r}" for r in ROLES} <= set(new["reads"])
    }
    return old | dict(sources=new["sources"], audited=audited)


def reconcile(
    man: dict,
    reads: dict,
    decisions: dict,
    registry: dict,
    published: dict[str, dict],
    not_after: dt.date,
    publish: Collection[str] = (),
    audits: dict | None = None,
    show_evidence: bool = False,
) -> tuple[dict[str, dict], dict[str, dict], dict[str, Any], list[dict]]:
    """Returns (reports by end date, films by id, review list, corrections applied).

    `published` holds the reports as they stand published; `publish` names the report weeks asked to go live now.
    `audits` holds the independent transcriptions: {source sha256: {auditor: read}}.
    """
    audits = audits or {}
    weeks: dict[str, dict] = {}
    held = []
    for sha in sorted(man):
        w = source_week(sha, reads, not_after, decisions.get("sources", {}))
        if "held" in w:
            candidates = w.get("candidates", [])
            held.append(dict(source=sha[:12], name=man[sha]["name"], reason=w["held"], candidates=candidates))
        elif w["end"] not in published and any(old_cut(reads.get((sha, r), {})) for r in ROLES):
            said = "a read was made of crops an older cutter gave; `extract` has not renewed it"
            held.append(dict(source=sha[:12], name=man[sha]["name"], reason=said, candidates=[w["end"]]))
        else:
            weeks.setdefault(w["end"], {}).setdefault(w["lang"], []).append(sha)
    reports = {
        end: build_report(end, eds, man, reads, decisions, audits, show_evidence)
        for end, eds in sorted(weeks.items())
    }
    corrected = decisions.get("corrections", {})
    # a published report speaks through images that were read whole and audited: until then it stands as it was
    stands = {
        end: standing(old, reports.get(end))
        for end, old in published.items()
        if end not in reports or unwitnessed(reports[end])
    }
    gone = stands.keys() - reports.keys()
    # a published entry keeps its film and run, unless a correction names that run: then identity is decided again
    pinned = {
        f"{end}/{e['rank']}": (e["film_id"], e["run_id"])
        for end, old in published.items()
        for e in old.get("entries", [])
        if end in stands or corrected.get(f"{end}/entries/{e['rank']}/film", {}).get("old") != e["run_id"]
    }
    # before the films are named, so that a film's public title comes from what is published too
    kept = {
        end: protect(end, old, reports[end], corrected) for end, old in published.items() if end not in stands
    }
    # one that stands still names its films; what is asked of it then was asked before
    reports |= {end: deepcopy(rep) | dict(checks=[]) for end, rep in stands.items()}
    films = assign(reports, decisions, registry, pinned)
    unsettled_identities(published, reports, pinned, decisions.get("identity", {}))
    corrections = film_corrections(published, reports, corrected)
    flags: list[dict] = []
    for more, moves in kept.values():
        flags += more
        corrections += moves
    reports |= stands
    said = "the published report can no longer be rebuilt from its sources"
    flags += [flag(end, "", "correction", said) for end in sorted(gone)]
    disputed = prices.contradicted(reports)
    waiting: list[dict] = []
    in_order = not held  # reports publish oldest first, and nothing new while a source is held
    for end, rep in sorted(reports.items()):
        for path, holder, key in fields_of(rep):
            f = holder[key]
            if f["status"] == "flagged":
                flags.append(flag(end, path, "value", f["note"], readings=f["readings"]))
        if end not in stands or end in gone:
            waiting += prices.review(rep, flags, decisions, reads, audits, disputed)
        flags += [
            flag(end, c["path"], c["rule"], c["message"]) for c in rep["checks"] if c["status"] == "flagged"
        ]
        live = end in published or (end in publish and in_order and not_ready(rep) is None)
        rep["state"] = "published" if live else "draft"
        in_order = in_order and live
    review = dict(held=held, open=flags) | (dict(price_review=waiting) if waiting else {})
    return dict(sorted(reports.items())), films, review, corrections


def week_map(reports: dict, man: dict, held: list[dict]) -> list[dict]:
    """Every report week from the start of the series to the latest report: has a report or not, and where it is.

    A week an unread image may belong to is "pending", not "no report". A no-report week carries the date the
    Commission's pages were last checked.
    """
    out = []
    checked = max((s.get("last_checked") or "" for s in man.values()), default="")[:10] or None
    maybe = {c for h in held for c in h.get("candidates", [])}
    unplaced = any(not h.get("candidates") for h in held)
    for end in weeks_until(max(reports)) if reports else []:
        rep = reports.get(end)
        y, m, n = label_month(dt.date.fromisoformat(end))
        start = str(dt.date.fromisoformat(end) - dt.timedelta(days=6))
        row = dict(end_date=end, start=start, report=rep is not None, month=f"{y}-{m:02d}", ordinal=n)
        if rep:
            row |= {k: rep[k] for k in ("month", "ordinal") if k in rep}
            row |= dict(
                state=rep["state"],
                editions=sorted({s["lang"] for s in rep["sources"]}),
                online=any(man[s["sha256"]]["available"] for s in rep["sources"] if s["sha256"] in man),
            )
        else:
            row |= dict(last_checked=checked, pending=end in maybe or unplaced)
        out.append(row)
    return out


def weeks_until(last: str) -> list[str]:
    n = (dt.date.fromisoformat(last) - FIRST_WEEK_END).days // 7
    return [str(FIRST_WEEK_END + dt.timedelta(days=7 * i)) for i in range(n + 1)]


def model_key(name) -> str:
    """One key for a model's names: "Claude Opus 5.5", "claude-opus-5-5", a dated snapshot of it, and the same model
    behind a provider's route such as "my-provider/claude-opus-5-5"."""
    if not isinstance(name, str):
        return ""
    name = re.sub(r"[^a-z0-9]+", "-", name.rsplit("/", 1)[-1].lower()).strip("-")
    return re.sub(r"-(\d{8}|\d{4}-\d{2}-\d{2})$", "", name)


def made_a_read(model: str, reads: list[dict]) -> str | None:
    """The role of the read, among one image's `reads`, that `model` made, as asked or as served; or None. An auditor
    must have made neither (ADR 0005), and read B may have fallen to a second Claude model."""
    names = ("model", "served_by")
    return next(
        (r["role"] for r in reads if any(r.get(k) and model_key(r[k]) == model_key(model) for k in names)),
        None,
    )


def reads_on_disk() -> dict:
    """Every read data/reads/ holds, {(source sha256, role): read}. One with no model named does not count as whole,
    nor does a read B by the model that made read A."""
    reads = {}
    for f in sorted((store.DATA / "reads").glob("*.json")):
        rec = store.load(f)
        rec["complete"] = bool(
            rec.get("complete") and model_key(rec.get("model")) and model_key(rec.get("served_by"))
        )
        reads[rec["source"], rec["role"]] = rec
    for (sha, role), rec in reads.items():
        first = reads.get((sha, "a"))
        if (
            role == "b"
            and first
            and any(made_a_read(rec.get(k, ""), [first]) for k in ("model", "served_by"))
        ):
            rec["complete"] = False
    return reads


def audits_on_disk(reads: dict) -> tuple[dict[str, dict], list[str]]:
    """The audits data/audits/ holds that count, {source sha256: {auditor: transcription}}, and why each other one
    does not."""
    audits: dict[str, dict] = {}
    not_counted = []
    for f in sorted((store.DATA / "audits").glob("*.json")):
        rec = store.load(f)
        model, sha = rec.get("model"), rec["source"]
        if not model_key(model) or not complete(rec.get("read")):
            not_counted.append(f"{f.name}, incomplete audit or missing model")
        elif role := made_a_read(model, [r for (s, _), r in reads.items() if s == sha]):
            not_counted.append(f"{f.name}, by {model}, which made read {role} of that image")
        elif not rec.get("cut") or rec["cut"] != reads.get((sha, "a"), {}).get("cut"):
            not_counted.append(f"{f.name}, made of other crops than read a")
        else:
            audits.setdefault(sha, {})[rec["auditor"]] = rec["read"]
    return audits, not_counted


def on_disk() -> dict[str, Any]:
    """What a replay starts from, as data/ holds it: the arguments of `reconcile` that are not a choice. An audit
    that does not count is left out, and said."""
    man, reads, reports = store.manifest(), reads_on_disk(), store.reports()
    audits, not_counted = audits_on_disk(reads)
    for why in not_counted:
        print(f"not counted: {why}")
    stamps = [s[k] for s in man.values() for k in ("fetched_at", "last_checked") if s.get(k)]
    seen = dt.date.fromisoformat(max(stamps)[:10]) if stamps else FIRST_WEEK_END + dt.timedelta(days=5 * 365)
    return dict(
        man=man,
        reads=reads,
        audits=audits,
        decisions=store.data("decisions"),
        registry=store.data("films"),
        published={end: reports[end] for end in live(reports)},
        not_after=seen + dt.timedelta(days=7),
    )


def move(c: dict) -> tuple:
    """A correction is one move: from a value and precision to a value and precision."""
    return tuple(c[side].get(k) for side in ("old", "new") for k in ("value", "precision"))


def live(reports: dict[str, dict]) -> list[str]:
    return [end for end, r in sorted(reports.items()) if r.get("state") == "published"]


def run(check: bool = False, publish: str | None = None) -> int:
    held = on_disk()
    # every week that can have a report, so also one first built in this run
    want = {e for e in weeks_until(str(held["not_after"])) if publish and (publish == "all" or e <= publish)}
    reports, films, review, corrections = reconcile(**held, publish=want)
    log = store.data("corrections", [])
    logged = {(c["report"], c["path"], c["date"], move(c)) for c in log}
    log += [c for c in corrections if (c["report"], c["path"], c["date"], move(c)) not in logged]
    weeks = week_map(reports, held["man"], review["held"])
    files: dict[str, Any] = {f"reports/{end}": rep for end, rep in reports.items()}
    files |= dict(films=films, review=review, corrections=log, weeks=weeks)
    changed = [
        f"{name.split('/')[-1]}.json"
        for name, obj in files.items()
        if (store.differs if check else store.save)(store.in_data(name), obj)
    ]
    # a draft whose image is held now, or belongs to another week: a published report always stands
    stale = [f.name for f in sorted((store.DATA / "reports").glob("*.json")) if f.stem not in reports]
    for name in [] if check else stale:
        (store.DATA / "reports" / name).unlink()

    flagged = {o["report"] for o in review["open"]}
    waits = {end: why for end, r in reports.items() if (why := not_ready(r))}
    drafts = [f"{end}: {why}" for end, why in waits.items() if reports[end]["state"] != "published"]
    print(
        f"sources {len(held['man'])}, held {len(review['held'])}; "
        f"reports {len(reports)} ({len(live(reports))} published), films {len(films)}; "
        f"open flags {len(review['open'])} {dict(Counter(o['kind'] for o in review['open']))}; "
        f"price reviews {len(review.get('price_review', []))}; clean reports {len(reports.keys() - flagged)}; "
        f"ready to publish {len(reports) - len(waits)}"
    )
    if drafts:
        print(f"not ready to publish: {len(drafts)} reports, such as {drafts[0]}")
    print(
        f"report weeks {len(weeks)}: with a report {sum(w['report'] for w in weeks)}, "
        f"no report {sum(not w['report'] for w in weeks)}; "
        f"with an English edition {sum('en' in w.get('editions', []) for w in weeks)}"
    )
    if not check:
        print(f"wrote {len(changed)} files" + (f"; drafts taken back: {stale}" if stale else ""))
    elif changed or stale:
        print(f"the files in git differ from the replay: {changed[:10]} {stale[:10]}")
        return 1
    return 0
