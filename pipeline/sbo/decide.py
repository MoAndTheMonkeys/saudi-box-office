"""Review decisions, written the one way the Reconciler reads them (data/decisions.json).

A reviewer is whoever looked at the crop: the unattended reviewer or a person. Each decision carries who made it, the date
and the reason, and is tied to the evidence it was made on, so it reopens if a new reading changes that evidence.
Nothing here changes a report: run `sbo reconcile` afterwards.
"""

from __future__ import annotations

import datetime as dt
import sys

from . import store
from .prices import explained
from .reconciler import on_disk, reconcile
from .report import BLOCKING, PRICE_RULES, fields_of


def _replay(end: str, **changed) -> dict:
    """One week's report as the files give it, with what every field and check stands on."""
    return reconcile(**on_disk() | changed, show_evidence=True)[0][end]


def _record(kind: str, key: str, decision: dict, **optional) -> dict:
    decision |= {k: v for k, v in optional.items() if v}
    decisions = store.data("decisions")
    decisions.setdefault(kind, {})[key] = decision
    store.put("decisions", decisions)
    return decision


def _refused_ending(f: dict, src: str, value: str, reason: str) -> str | None:
    """Why the reason may not name a print the way it does, or None.

    The site tells the Commission's misprint from a misreading by the reason's ending alone
    (site/src/lib/decided.ts), so a reason that names a print ends with "Printed: <what this edition's readers read>".
    """
    said, print_of = reason.rstrip(), f["printed"]
    if "printed:" not in reason.lower() or said.endswith(f"Printed: {print_of[src]}"):
        return None
    other = next((s for s, p in print_of.items() if p != value and said.endswith(f"Printed: {p}")), None)
    if other:
        return (
            f"the reason ends with the print of {other}, not of {src}: to record the value as the misprint of "
            f"{other}, give --source {other}"
        )
    if print_of[src]:
        ending = f"Printed: {print_of[src]}"
        return f"the reason names a print, so it must end with exactly {ending!r}, as the readers of {src} read it"
    return f"the readers of {src} read nothing printed, which no reason can end with: leave the Printed: ending out"


def set_field(
    key: str,
    printed: str,
    reason: str,
    by: str,
    date: str,
    source: str | None = None,
    public: list[str] | None = None,
) -> dict:
    """`key` is "<week end>/<path>", such as "2025-07-05/entries/9/cum_revenue"; `printed` is the value as the report
    would print it.

    `source` names the edition the value is read from: the first, unless another edition is the one whose readers
    both read it, so the site shows it as that edition prints it. It stays on the first edition where one of its own
    readers read the value, or an auditor's open flag doubts it: its readers misread their card, and the reconciler
    settles an auditor's flag only on the edition the flag names.
    """
    end, path = key.split("/", 1)
    # the field as the reads of now give it: with no decision on it yet, and not held to a published value
    decisions = store.data("decisions")
    others = {k: v for k, v in decisions.get("fields", {}).items() if k != key}
    rep = _replay(end, decisions=decisions | dict(fields=others), published={})
    f = next(holder[k] for p, holder, k in fields_of(rep) if p == path)
    if source is not None and source not in f["printed"]:
        raise SystemExit(f"{source} is not a source of {key}: {', '.join(f['printed'])}")
    first = f["chosen"]
    read_by: dict[str, set[str]] = {}
    for reader, text in f["readings"].items():
        read_by.setdefault(reader.split(".")[0], set()).add(text)
    first_doubted = any(
        said.startswith(f"{first}.")
        for c in rep["checks"]
        if (c["rule"], c["path"], c["status"]) == ("audit", path, "flagged")
        for said in c["message"].split("; ")
    )
    if source is None and printed not in read_by[first] and not first_doubted:
        source = next((s for s, texts in read_by.items() if texts == {printed}), None)
    if why := _refused_ending(f, source or first, printed, reason):
        raise SystemExit(f"{why} (docs/weekly-run.md, step 4)")
    d = dict(printed=printed, reason=reason, by=by, date=date, evidence=f["evidence"])
    return _record("fields", key, d, source=source, public=public)


def accept(key: str, reason: str, by: str, date: str, public: list[str] | None = None) -> dict:
    """`key` is "<week end>/<rule>/<path>", such as "2024-05-04/audit/entries/10/title": the check fired on a value
    that is printed that way."""
    end, rule, path = key.split("/", 2)
    price = rule in PRICE_RULES
    if rule in BLOCKING:
        raise SystemExit("A missing or incomplete read must be completed.")
    if price and not explained(reason, public):
        raise SystemExit("Price reviews need both public explanations.")
    wanted = (rule, path, "price_review" if price else "flagged")
    c = next((c for c in _replay(end)["checks"] if (c["rule"], c["path"], c["status"]) == wanted), None)
    if c is None:
        raise SystemExit(
            f"No pending price review for {key}. Investigate public conflicts before accepting."
            if price
            else f"no open check {rule} on {path} in the report for {end}"
        )
    d = dict(reason=reason, by=by, date=date, evidence=c["evidence"])
    return _record("checks", key, d, public=public)


def identity(key: str, choice: str, reason: str, by: str, date: str, film: str | None = None) -> dict:
    """`key` is "<week end>/<rank>". `choice`: existing (the same run of a known film), new_run or new_film; `film`
    names the known film."""
    return _record("identity", key, dict(choice=choice, reason=reason, by=by, date=date), film=film)


def run(
    kind: str,
    key: str,
    value: str,
    reason: str,
    by: str,
    public: list[str] | None,
    film: str | None,
    source: str | None,
) -> int:
    who = (reason, by, str(dt.date.today()))
    if kind == "identity":
        print(identity(key, value, *who, film))
    elif not public or not all(t.strip() for t in public):
        print("set and accept require --public EN AR", file=sys.stderr)
        return 2
    elif kind == "set":
        print(set_field(key, value, *who, source, public))
    else:
        print(accept(key, *who, public))
    return 0
