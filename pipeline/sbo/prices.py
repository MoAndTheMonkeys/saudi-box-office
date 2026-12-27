"""An unusual ticket price that nothing contradicts waits for an internal review, off the public marks.

A price outside PRICE is flagged by its own report (report.py). Here each one is judged again on the values the
report ends up with, after every other check: a conflict anywhere near it keeps its warning public.
"""

from __future__ import annotations

from .figures import parse_figure
from .report import PRICE_RULES, evidence, judge, not_ready, price_finding, price_interval, public

MARKET_RATIO = (0.4, 2.0)  # of the week's own average price. Triage only, never a quoted ticket price.


def explained(reason, both_languages) -> bool:
    """Does a decision on a price give a reason and a public text in each language?"""
    texts = [reason, *both_languages] if isinstance(both_languages, list) else []
    return len(texts) == 3 and all(isinstance(t, str) and t.strip() for t in texts)


def under(row: str, path: str) -> bool:
    return path == row or path.startswith(row + "/")


def contradicted(reports: dict[str, dict]) -> set[tuple[str, str]]:
    """The (week, run) whose next appearance raises a check across weeks: that check doubts the earlier week too."""
    week_of: dict[str, str] = {}
    latest: dict[str, tuple[str, str]] = {}
    out = set()
    for end, rep in sorted(reports.items()):
        for e in rep["entries"]:
            row, run, film = f"entries/{e['rank']}", e["run_id"], e["film_id"]
            rules = {c["rule"] for c in rep["checks"] if c["status"] == "flagged" and under(row, c["path"])}
            if run in week_of and rules & {"cum_band", "cum_fell", "identity", "week_counter"}:
                out.add((week_of[run], run))
            if "identity" in rules and film in latest:  # an open reset stands as a new run of the film
                out.add(latest[film])
            week_of[run], latest[film] = end, (end, run)
    return out


def opening(entry: dict) -> bool:
    """A confirmed first week whose totals are the week's own figures: only then is a total one week's price."""
    weeks = entry["weeks_in_release"]
    return (weeks["status"], weeks["value"]) == ("confirmed", 1) and all(
        entry[wk]["status"] == "confirmed"
        and abs(entry[wk]["value"] - entry[cum]["value"]) <= entry[wk]["precision"] + entry[cum]["precision"]
        for wk, cum in zip(*PRICE_RULES.values(), strict=True)
    )


def witnessed(rep: dict, entry: dict, fields: set[str], reads: dict, audits: dict) -> bool:
    """Did both reads and every audit of each current image see these figures, in this precision, with no doubt?

    Any unsure mark on the row or the header counts: readers use free text, so its spelling proves nothing.
    """
    for src in rep["sources"]:
        if not src["current"]:
            continue
        sha, auditors = src["sha256"], rep["audited"].get(src["id"])
        seen = [reads[sha, role]["read"] for role in "ab" if (sha, role) in reads]
        if len(seen) != 2 or not auditors or not set(auditors) <= set(audits.get(sha, {})):
            return False
        for raw in [*seen, *(audits[sha][who] for who in auditors)]:
            card = next(c for c in raw["entries"] if c["rank"] == entry["rank"])
            for said, held, names in (raw["header"], rep, ("revenue", "tickets")), (card, entry, fields):
                if any(said.get("unsure", [])):
                    return False
                if any(parse_figure(said.get(k)) != (held[k]["value"], held[k]["precision"]) for k in names):
                    return False
    return True


def review(
    rep: dict, open_flags: list[dict], decisions: dict, reads: dict, audits: dict, disputed: set
) -> list[dict]:
    """Judge the report's prices again, put them first among its checks, and return those waiting for a review.

    A conflict rules out both pairs of the row. A published week that can no longer be rebuilt keeps its old fields,
    but not an old price approval.
    """
    end = rep["end_date"]
    before = {(c["path"], c["rule"]): c for c in rep["checks"] if c["rule"] in PRICE_RULES}
    others = [c for c in rep["checks"] if c["rule"] not in PRICE_RULES]
    conflicts = {o["path"] for o in open_flags if o["report"] == end}
    conflicts |= {c["path"] for c in others if c["status"] == "flagged"}
    market = [rep[k] for k in ("revenue", "tickets") if k in rep]
    average = (
        price_interval(*market)
        if len(market) == 2 and all(f["status"] == "confirmed" for f in market)
        else None
    )
    sound = average and all(p.startswith("entries/") for p in conflicts) and not not_ready(rep)
    prices, waiting = [], []
    for e in rep["entries"]:
        row, checks = f"entries/{e['rank']}", []
        plausible = sound and (end, e["run_id"]) not in disputed and not any(under(row, p) for p in conflicts)
        for rule, (rk, tk) in PRICE_RULES.items():
            if not (found := price_finding(e, rule)):
                # a protected published value can be in range while the new image's is not: the warning stays
                if (kept := before.get((f"{row}/{rk}", rule))) and kept["status"] == "flagged":
                    checks.append(kept)
                    plausible = False
                continue
            checks.append(judge(decisions, end, *found))
            pair = price_interval(e[rk], e[tk])
            in_market = (
                average
                and pair
                and pair[0] >= MARKET_RATIO[0] * average[1]
                and pair[1] <= MARKET_RATIO[1] * average[0]
            )
            plausible = plausible and in_market and (rule == "price_week" or opening(e))
        prices += checks
        fields = {k for c in checks for k in PRICE_RULES[c["rule"]]}
        if not fields or not plausible or any(e[k]["status"] != "confirmed" for k in fields):
            continue
        if not witnessed(rep, e, fields, reads, audits):
            continue
        for c in checks:
            basis = [(f["value"], f["precision"]) for f in (*market, *(e[k] for k in PRICE_RULES[c["rule"]]))]
            ev = evidence([rep["sources"], e["run_id"], c["message"], basis])
            d = decisions.get("checks", {}).get(f"{end}/{c['rule']}/{c['path']}") or {}
            if d.get("evidence") == ev and explained(d.get("reason"), d.get("public")):
                del c["evidence"]
                c |= dict(status="accepted", note=d["reason"]) | public(d)
                continue
            c |= dict(status="price_review", evidence=ev)
            sar = round(market[0]["value"] / market[1]["value"], 2)
            waiting.append(
                dict(report=end, path=c["path"], kind=c["rule"], message=c["message"], market_sar=sar)
            )
    rep["checks"] = prices + others
    return waiting
