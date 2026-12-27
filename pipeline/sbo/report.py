"""One report week from its sources: every field with its evidence, and the checks a single report must pass.

A value is confirmed only when every read of every edition converts to the same value. Anything else is flagged until
a reviewer decides it (data/decisions.json). A decision is tied to the evidence it was made on, and reopens if that
evidence changes.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
from collections.abc import Iterator
from itertools import chain, pairwise

from .figures import is_arabic, label_month, parse_label, parse_week
from .transcription import CARD, CONVERT, DATES, FIGS, HEAD, complete, printed, title_words, unmatched_doubts

BLOCKING = {"missing_read", "incomplete_read"}  # with one of these open the report cannot be built or shown
PRICE = (25, 90)  # SAR per ticket
PRICE_RULES = {"price_week": ("week_revenue", "week_tickets"), "price_total": ("cum_revenue", "cum_tickets")}
# Never waived by accepting the check: a read is made again, an identity is decided, a price has its own review.
NOT_WAIVED = {*BLOCKING, *PRICE_RULES, "identity"}

Finding = tuple[str, str, str]  # rule, path, message


def evidence(obj) -> str:
    return hashlib.sha256(json.dumps(obj, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]


def public(decision: dict) -> dict:
    """The reviewer's bilingual explanation, where one was given."""
    return {"public": decision["public"]} if decision.get("public") else {}


def judge(decisions: dict, end: str, rule: str, path: str, message: str, soft: bool = False) -> dict:
    """A check that fired: noted (soft), accepted by a reviewer on this same message, or flagged."""
    rec = dict(rule=rule, path=path, message=message)
    if soft:
        return rec | dict(status="noted")
    d, ev = decisions.get("checks", {}).get(f"{end}/{rule}/{path}"), evidence(message)
    if d and d.get("evidence") == ev and rule not in NOT_WAIVED:
        return rec | dict(status="accepted", note=d["reason"]) | public(d)
    return rec | dict(status="flagged", evidence=ev)


def build_field(
    name: str, witnesses: list[tuple[str, str, str, bool]], order: list[str], d: dict | None, show=False
) -> dict:
    """One Field from its witnesses, read A first: (source id, read role, printed text, marked unsure).

    Titles agree inside each source only: editions print them in different languages. Agreement is not enough when a
    reader was unsure: two readers can share a guess. A review stands on agreed reads too, since the Commission
    itself misprints a unit now and then: the reviewer sets the figure and the printed text stays on record.
    """
    conv = CONVERT[name]
    readings = {f"{s}.{role}": text for s, role, text, _ in witnesses}
    doubt = sorted(f"{s}.{role}" for s, role, _, unsure in witnesses if unsure)
    print_of: dict[str, str] = {}
    keys: dict[str, set] = {}
    for s, _, text, _ in witnesses:
        print_of.setdefault(s, text)
        c = conv(text)
        keys.setdefault(s if name == "title" else "", set()).add(c and c[0])
    agreed = all(len(g) == 1 and None not in g for g in keys.values())
    ev = evidence(dict(readings=readings, unsure=doubt))
    settled = d is not None and d.get("evidence") == ev
    chosen = next(s for s in order if s in print_of)
    out = dict(printed=print_of, chosen=chosen, value=None)
    if d and settled and (c := conv(d["printed"])):
        out |= (
            c[1] | dict(status="reviewed", note=d["reason"], set=d["printed"], readings=readings) | public(d)
        )
        out["chosen"] = d.get("source", chosen)
    else:
        if first := conv(print_of[chosen]):  # provisional when flagged, so later checks can run
            out |= first[1]
        if agreed and not doubt and not settled:
            out["status"] = "confirmed"
        else:
            note = (
                "the review was made on other evidence"
                if d
                else "the reads disagree or cannot be converted"
                if not agreed
                else f"a reader marked it unsure: {', '.join(doubt)}"
            )
            out |= dict(status="flagged", readings=readings, evidence=ev, note=note)
    return out | dict(readings=readings, evidence=ev) if show else out


def source_week(sha: str, reads: dict, not_after: dt.date, decisions: dict) -> dict:
    """Which report week and language a source is, from what is printed in it, never from its file name.

    One reader's word does not place a report: both must give the one same week.
    """
    if d := decisions.get(sha[:12]):
        return dict(end=d["end"], lang=d["lang"])
    mine = [reads[sha, role]["read"].get("header") or {} for role in "ab" if (sha, role) in reads]
    if len(mine) < 2:
        return dict(held="only one of its two reads exists" if mine else "not read yet")
    said = [(h.get("week_label", ""), h.get("date_range", "")) for h in mine]
    langs = {"ar" if is_arabic("".join(s)) else "en" for s in said}
    weeks = [set(parse_week(*s, not_after)) for s in said]
    both = weeks[0] & weeks[1]
    if len(both) == len(langs) == 1:
        return dict(end=str(both.pop()), lang=langs.pop())
    return dict(
        held=f"the printed dates do not give one report week: {[sorted(map(str, w)) for w in weeks]}, "
        f"languages {sorted(langs)}",
        candidates=sorted(map(str, weeks[0] | weeks[1])),
    )


def editions_of(editions: dict[str, list[str]], man: dict) -> list[dict]:
    """The report's sources, the Arabic edition first, oldest first. An earlier image of an edition whose order is
    known is superseded, and so is one the fetcher saw replaced at its own address."""
    out = []
    for lang in ("ar", "en"):
        shas = sorted(editions.get(lang, []), key=lambda s: (man[s]["fetched_at"] or "", man[s]["name"]))
        dated = all(man[s]["fetched_at"] for s in shas)
        replaced = {man[s].get("replaces") for s in shas}
        for i, s in enumerate(shas, 1):
            current = (i == len(shas) or not dated) and s not in replaced
            out.append(dict(id=s[:12], sha256=s, lang=lang, revision=i, current=current))
    return out


def label_findings(end: str, rep: dict, witnesses: list[tuple[str, str, dict]]) -> Iterator[Finding]:
    """Sets the report's month and ordinal from its printed labels, and says where they are doubtful."""
    labels = {}
    for s, role, rd in witnesses:
        head = rd["header"]
        labels[f"{s}.{role}"] = parse_label(head["week_label"])
        if shaky := sorted(set(DATES) & set(head.get("unsure", []))):
            said = f"'{head['week_label']}', '{head['date_range']}'"
            yield "dates_unsure", "label", f"read {s}.{role} marked {shaky} as unsure: {said}"
    y, m, n = label_month(dt.date.fromisoformat(end))
    ordinals = {o for o, _ in labels.values()} - {None}
    months = {mo for _, mo in labels.values()} - {None}
    if len(ordinals) != 1 or len(months) > 1:
        yield "label", "label", f"the week label is not read the same by all: {labels}"
        return
    o, mo = ordinals.pop(), months.pop() if months else m
    rep["ordinal"], rep["month"] = o, f"{y + (mo == 1 and m == 12) - (mo == 12 and m == 1)}-{mo:02d}"
    if (o, mo) != (n, m):
        said = f"printed as week {o} of month {mo}"
        yield "label_month", "label", f"{said}; the majority-of-days rule gives week {n} of month {m}"


def audit_findings(end: str, fields: dict, blind: list[tuple[str, str, dict]]) -> Iterator[Finding]:
    """Each independent reader's transcription of a current source, against what we read on that same image."""
    differ: dict[str, list[str]] = {}
    week_after = dt.date.fromisoformat(end) + dt.timedelta(days=7)
    for sid, who, rd in blind:
        label, dates = (rd["header"][k] for k in DATES)
        if end not in map(str, parse_week(label, dates, week_after)):
            said = f"{sid}.{who} reads the dates as '{dates}' under '{label}', which is not this report week"
            differ.setdefault("label", []).append(said)
        for path, theirs, _ in printed(rd):
            f, name = fields[path], path.rsplit("/", 1)[-1]
            ours = f["printed"].get(sid)
            if ours is None or ours == theirs:
                continue
            conv = title_words if name == "title" else CONVERT[name]
            a, b = conv(ours), conv(theirs)
            settled = b and f["status"] == "reviewed" and f["chosen"] == sid and conv(f["set"]) == b
            if (a is None or a != b) and not settled:
                differ.setdefault(path, []).append(f"{sid}.{who} reads '{theirs}' where we read '{ours}'")
    for path, differences in sorted(differ.items()):
        yield "audit", path, "; ".join(differences)


def doubt_findings(witnesses: list[tuple[str, str, dict]]) -> Iterator[Finding]:
    loose: dict[str, list[str]] = {}
    for s, role, rd in witnesses:
        for path, mark in unmatched_doubts(rd):
            loose.setdefault(path, []).append(f"{s}.{role}: '{mark}'")
    for path, marks in sorted(loose.items()):
        said = f"a reader marked something unsure that names no field: {', '.join(marks)}"
        yield "unsure_unmatched", path, said


def price_interval(revenue: dict, tickets: dict) -> tuple[float, float] | None:
    """The lowest and highest SAR a ticket the two printed figures allow, after their rounding."""
    r, t = revenue.get("value"), tickets.get("value")
    if r is None or not t:
        return None
    rp, tp = revenue.get("precision", 1), tickets.get("precision", 1)
    return max(0, r - rp) / (t + tp), (r + rp) / (t - tp) if t > tp else float("inf")


def price_finding(entry: dict, rule: str) -> Finding | None:
    rk, tk = PRICE_RULES[rule]
    pair = price_interval(entry[rk], entry[tk])
    if not pair or (pair[1] >= PRICE[0] and pair[0] <= PRICE[1]):
        return None
    r, t = entry[rk]["value"], entry[tk]["value"]
    said = f"{r} SAR for {t} tickets is {r / t:.1f} SAR a ticket, outside {PRICE[0]} to {PRICE[1]}"
    return rule, f"entries/{entry['rank']}/{rk}", said


def sum_findings(rep: dict) -> Iterator[Finding]:
    """The figures of one report against each other, each allowed its printed rounding."""
    entries = rep["entries"]
    if any(f["value"] is None for f in [*(rep[k] for k in HEAD), *(e[k] for e in entries for k in FIGS)]):
        return
    for a, b in pairwise(entries):
        ours, above = b["week_revenue"]["value"], a["week_revenue"]["value"]
        if ours > above:
            said = f"rank {b['rank']} earned {ours} this week, above rank {a['rank']} with {above}"
            yield "rank_order", f"entries/{b['rank']}/week_revenue", said
    for e in entries:
        for wk, cum in zip(*PRICE_RULES.values(), strict=True):
            w, c = e[wk], e[cum]
            if c["value"] + c["precision"] < w["value"] - w["precision"]:
                said = f"total {c['value']} is below this week's {w['value']}"
                yield "cum_below_week", f"entries/{e['rank']}/{cum}", said
        yield from filter(None, (price_finding(e, rule) for rule in PRICE_RULES))
    for k, week in zip(("revenue", "tickets"), PRICE_RULES["price_week"], strict=True):
        market, total = rep[k], sum(e[week]["value"] for e in entries)
        if total > market["value"] + market["precision"] + sum(e[week]["precision"] for e in entries):
            yield (
                "top10_above_market",
                k,
                f"the top 10 add up to {total}, above the market's {market['value']}",
            )
    if (n := rep["films_screened"]["value"]) < 10:
        yield "films_below_10", "films_screened", f"{n} films screened, with ten in the top 10"


def build_report(
    end: str,
    editions: dict,
    man: dict,
    reads: dict,
    decisions: dict,
    audits: dict,
    show_evidence: bool = False,
) -> dict:
    sources = editions_of(editions, man)
    current = [s["sha256"] for s in sources if s["current"]]
    missing: list[Finding] = []
    witnesses = []  # (source id, role, read) for every complete read of a current source
    for sha in current:
        for role in "ab":
            rec, path = reads.get((sha, role)), f"sources/{sha[:12]}"
            if rec is None:
                missing.append(("missing_read", path, f"read {role} is missing"))
            elif not rec["complete"] or not complete(rec.get("read")):
                said = f"read {role} lacks a complete header or ten complete, uniquely ranked cards"
                missing.append(("incomplete_read", path, said))
            else:
                witnesses.append((sha[:12], role, rec["read"]))
    rep: dict = dict(
        end_date=end,
        start=str(dt.date.fromisoformat(end) - dt.timedelta(days=6)),
        sources=sources,
        reads=[f"{s}.{role}" for s, role, _ in witnesses],
        state="draft",
        entries=[],
        audited={},
    )
    found: Iterator[Finding] = iter(missing)
    if witnesses:
        seen: dict[str, list] = {}
        for s, role, rd in witnesses:
            lang = next(x["lang"] for x in sources if x["id"] == s)
            rep.setdefault(f"label_{lang}", " ".join(rd["header"]["week_label"].split()))
            for path, text, unsure in printed(rd):
                seen.setdefault(path, []).append((s, role, text, unsure))
        order, settled = [s[:12] for s in current], decisions.get("fields", {})
        fields = {
            path: build_field(path.rsplit("/", 1)[-1], w, order, settled.get(f"{end}/{path}"), show_evidence)
            for path, w in seen.items()
        }
        rep |= {k: fields[k] for k in HEAD}
        rep["entries"] = [dict(rank=r) | {k: fields[f"entries/{r}/{k}"] for k in CARD} for r in range(1, 11)]
        blind = [
            (sha[:12], who, rd)
            for sha in current
            for who, rd in sorted(audits.get(sha, {}).items())
            if complete(rd)
        ]
        for sid, who, _ in blind:
            rep["audited"].setdefault(sid, []).append(who)
        found = chain(
            missing,
            label_findings(end, rep, witnesses),
            audit_findings(end, fields, blind),
            doubt_findings(witnesses),
            sum_findings(rep),
        )
    rep["checks"] = [judge(decisions, end, *f) for f in found]
    return rep


def fields_of(rep: dict) -> Iterator[tuple[str, dict, str]]:
    """(path, holder, key) for every Field of a report: the object that holds it and the key it sits under."""
    for k in HEAD:
        if k in rep:
            yield k, rep, k
    for e in rep.get("entries", []):
        for k, f in e.items():
            if isinstance(f, dict) and "status" in f:
                yield f"entries/{e['rank']}/{k}", e, k


def unwitnessed(rep: dict) -> str | None:
    """What a report's images still lack before they may say anything in public, or None."""
    if any(c["rule"] in BLOCKING for c in rep.get("checks", [])):
        return "a read of one of its images is missing or incomplete"
    unaudited = [s["id"] for s in rep["sources"] if s["current"] and not rep.get("audited", {}).get(s["id"])]
    return f"no independent reader has audited {', '.join(unaudited)}" if unaudited else None


def not_ready(rep: dict) -> str | None:
    """Why a report cannot be published, or None. An open flag is no reason: the number is published and marked."""
    entries = rep.get("entries", [])
    if len(entries) != 10 or not rep.get("month"):
        return "it is not a full report (ten entries and a week label)"
    if why := unwitnessed(rep):
        return why
    empty = (h[k].get("value") is None for path, h, k in fields_of(rep) if not path.endswith("/rating"))
    if any(empty) or not all(e.get("film_id") for e in entries):
        return "a value has no reading at all"
    return None
