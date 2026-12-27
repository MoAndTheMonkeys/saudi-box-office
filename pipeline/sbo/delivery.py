"""Public release identity. The same comparison decides whether to deploy and whether the site is healthy."""

import hashlib
import json
from collections.abc import Callable
from pathlib import Path

from . import store

DOWNLOADS = ("sbo.json", "bench.json", "entries.csv", "reports.csv", "films.csv")


def site_tree() -> str:
    return store.git("rev-parse", "HEAD:site")


def fingerprint() -> str:
    """Exclude routine check stamps. Availability, provenance, decisions, flags and site code all matter."""
    h = hashlib.sha256(site_tree().encode())
    for p in sorted([*store.DATA.glob("*.json"), *(store.DATA / "reports").glob("*.json")]):
        if p.name == "fetch.json":
            continue
        h.update(str(p.relative_to(store.DATA)).encode())
        if p.name in {"sources.json", "weeks.json"}:
            data = store.load(p)
            for record in data.values() if isinstance(data, dict) else data:
                record.pop("last_checked", None)
            h.update(store.dumps(data).encode())
        else:
            h.update(p.read_bytes())
    return h.hexdigest()


def stamp(dist: Path, release: str, commit: str) -> dict:
    files = {name: store.sha256((dist / "data" / name).read_bytes()) for name in DOWNLOADS}
    proof = dict(release=release, commit=commit, files=files)
    store.save(dist / "data" / "release.json", proof)
    return proof


def verify(get: Callable[[str], bytes], wanted: str) -> dict:
    proof = json.loads(get("/data/release.json"))
    files = proof.get("files") if isinstance(proof, dict) and proof.get("release") == wanted else None
    if not isinstance(files, dict):
        raise ValueError("the site has a different release")
    for name in DOWNLOADS:
        if store.sha256(get("/data/" + name)) != files.get(name):
            raise ValueError(f"stale or incomplete {name}")
    for lang in ("en", "ar", "en/compare", "ar/compare"):
        if f'name="sbo-release" content="{wanted}"'.encode() not in get(f"/{lang}/"):
            raise ValueError(f"stale /{lang}/ page")
    return proof
