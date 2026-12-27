"""The blind audit: the crops an independent model transcribes, and the intake of what it wrote.

`todo` cuts the crops of each image nobody has audited into store/audit/<week end>/<source>/ (the header and the ten
cards, as the readers saw them) beside HOW.txt, the transcription rules. The auditor writes audit-read.<name>.json in
that folder and never sees our values, so it cannot simply agree with them. `take` brings those files into
data/audits/, where the Reconciler compares each with what we read. The folder is outside git: the images are the
Commission's.
"""

from __future__ import annotations

import datetime as dt
import sys
import time
from pathlib import Path

from . import store
from .extractor import INSTRUCTIONS, ROLES, make_crops, read_path
from .reconciler import audits_on_disk, made_a_read, model_key, reads_on_disk
from .transcription import complete

AUDIT = store.STORE / "audit"
CUT = "cut.txt"  # in each source's folder: how its crops were cut
HOW = (
    INSTRUCTIONS
    + """

The images of one report are in one folder: header.png, then card-01.png to card-10.png (one film card each).
Write your transcription as JSON, in this exact shape, with every figure as the printed text:
{"header": {"week_label": "", "date_range": "", "revenue": "", "tickets": "", "films_screened": "", "unsure": []},
 "entries": [{"rank": 1, "title": "", "rating": "", "country": "", "week_in_release": 1, "week_revenue": "",
              "week_tickets": "", "cum_revenue": "", "cum_tickets": "", "unsure": []}, ... ten entries ...]}
"""
)
NEITHER = "an auditor must have made neither"


def cut_in(folder: Path) -> str | None:
    """How the crops in a source's folder were cut, the `cut` of a read made of the same ones."""
    return (folder / CUT).read_text(encoding="utf-8") if (folder / CUT).exists() else None


def pack(only: list[str] | None = None) -> list[str]:
    """Cut the crops of every source, or of the week-ending dates in `only`. Where today's cutter cuts otherwise than
    the folder says, a transcription of the old crops is deleted with them."""
    man = store.manifest()
    done = []
    AUDIT.mkdir(parents=True, exist_ok=True)
    for end, rep in store.reports().items():
        if (only and end not in only) or not rep.get("entries"):
            continue
        for s in rep["sources"]:
            out = AUDIT / end / s["id"]
            crops = make_crops(store.image_path(s["sha256"], man[s["sha256"]]).read_bytes())
            if cut_in(out) != crops["cut"]:
                for old in out.glob("audit-read.*.json"):
                    old.unlink()
            out.mkdir(parents=True, exist_ok=True)
            (out / "header.png").write_bytes(crops["header"])
            for i, c in enumerate(crops["cards"], 1):
                (out / f"card-{i:02d}.png").write_bytes(c)
            (out / CUT).write_text(crops["cut"], encoding="utf-8")
            done.append(str(out))
    (AUDIT / "HOW.txt").write_text(HOW, encoding="utf-8")
    return done


def _read_by(model: str, sha: str) -> str | None:
    """The role of the read of this image that `model` made, or None."""
    return made_a_read(model, [store.load(p) for r in ROLES if (p := read_path(sha, r)).exists()])


def _transcription(path) -> dict | None:
    """A whole transcription, its ranks as numbers, or None."""
    try:
        rd = store.load(path)
        for c in rd["entries"]:
            if isinstance(c["rank"], str):
                c["rank"] = int(c["rank"])
    except (ValueError, KeyError, TypeError):
        return None
    return rd if complete(rd) else None


def take(today: str, models: dict[str, str]) -> tuple[int, list[str]]:
    """Bring every finished transcription into data/audits/. Returns (files written, refusals).

    `models` names the model that actually served each auditor's transcription, as its delegate reported it. A new or
    changed transcription is refused without one, and refused when that model made either read of the image, since an
    auditor must be a third pair of eyes. One already taken keeps its model and date.
    """
    full = {s[:12]: s for s in store.manifest()}
    wrote, refused = 0, []
    batch = store.load(AUDIT / "batch.json", {})
    for got in sorted(AUDIT.glob("*/*/audit-read.*.json")):
        sid, who = got.parent.name, got.name.split(".")[1]
        if batch and (sid not in batch["sources"] or got.stat().st_mtime_ns < batch["since"]):
            continue
        # without its route ("my-provider/claude-fable-5-2"): the route names an account, and data/ is public
        rd, model = _transcription(got), models.get(who, "").rsplit("/", 1)[-1]
        if rd is None or sid not in full:
            refused.append(f"{got}: incomplete transcription or unknown source")
            continue
        old, cut = store.data(f"audits/{sid}.{who}"), cut_in(got.parent)
        if (
            old
            and old["read"] == rd
            and old.get("cut") == cut
            and model_key(old.get("model"))
            and not _read_by(old["model"], full[sid])
        ):
            continue
        if not cut:
            refused.append(f"{got}: its folder does not say how its crops were cut; run `audit-todo` first")
        elif not model_key(model):
            refused.append(f"{got}: no model given for the auditor {who} (--model {who}=<model>)")
        elif role := _read_by(model, full[sid]):
            refused.append(f"{got}: {model} made read {role} of this image; {NEITHER}")
        else:
            rec = dict(source=full[sid], cut=cut, auditor=who, model=model, taken=today, read=rd)
            wrote += store.put(f"audits/{sid}.{who}", rec)
    return wrote, refused


def todo(auditor: str | None = None, model: str | None = None) -> tuple[list[str], list[str]]:
    """The crop folders of every current source that `auditor` (or, with no name, any auditor) has not transcribed,
    counting the audits as `reconcile` counts them, and why each image `model` made a read of is left out: `take`
    would refuse its transcription by that model. With a `model` the list is a batch: `take` then brings in only
    these sources, and only files written after this moment."""
    audits, _ = audits_on_disk(reads_on_disk())
    out, left = [], []
    for end, rep in store.reports().items():
        for s in rep.get("sources", []):
            done = audits.get(s["sha256"], {})
            if not s["current"] or not rep.get("entries") or (auditor in done if auditor else done):
                continue
            folder = f"{AUDIT / end / s['id']}/"
            if model and (role := _read_by(model, s["sha256"])):
                left.append(f"{folder}: {model} made read {role} of this image; {NEITHER}")
                continue
            pack(only=[end])
            out.append(folder)
    if model:
        sources = [folder.split("/")[-2] for folder in out]
        store.save(AUDIT / "batch.json", dict(since=time.time_ns(), sources=sources))
    return out, left


def run_pack(only: list[str] | None) -> int:
    print(f"audit pack: {len(pack(only))} source(s) in {AUDIT}")
    return 0


def run_todo(auditor: str | None, model: str | None) -> int:
    folders, left = todo(auditor, model)
    print("\n".join(folders))
    for line in left:  # the run sends stdout into the auditor's todo.txt (docs/weekly-run.md, step 3)
        print(f"left out: {line}", file=sys.stderr)
    return 0


def run_take(model: list[list[str]]) -> int:
    wrote, refused = take(str(dt.date.today()), {who: served for who, served in model})
    for refusal in refused:
        print(f"refused: {refusal}")
    print(f"audit: {wrote} transcription(s) written to data/audits/, {len(refused)} refused")
    return 1 if refused else 0
