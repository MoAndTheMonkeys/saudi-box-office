"""Where things live, and the one way JSON is written.

In git:      data/sources.json (the manifest), data/reads/ (raw reads), data/decisions.json (review decisions),
             data/reports/ and data/films.json (what the site reads).
Not in git:  store/sources/<sha256>.<ext>, the Commission's images (docs/adr/0003). The same bytes are in R2.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
STORE = ROOT / "store"
IMAGES = STORE / "sources"
TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".avif": "image/avif",
    ".webp": "image/webp",
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def dumps(obj) -> str:
    """Canonical form: sorted keys, 2-space indent, UTF-8, trailing newline. A rerun is byte-identical."""
    return json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def load(path: Path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write(path: Path, content: bytes) -> None:
    """The bytes go to a temporary file beside the target, which then replaces it in one step: a crash part way
    leaves the old file whole, never half of the new one."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    try:
        tmp.write_bytes(content)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def differs(path: Path, obj) -> bool:
    return not path.exists() or path.read_bytes() != dumps(obj).encode()


def save(path: Path, obj) -> bool:
    """Write only when the bytes change. Returns whether it wrote."""
    if changed := differs(path, obj):
        write(path, dumps(obj).encode())
    return changed


def in_data(name: str) -> Path:
    return DATA / f"{name}.json"


def data(name: str, default: list | dict | None = None):
    """data/<name>.json, or `default` (an empty object) when it is not there."""
    return load(in_data(name), {} if default is None else default)


def put(name: str, obj) -> bool:
    return save(in_data(name), obj)


def manifest() -> dict:
    return data("sources")


def reports() -> dict[str, dict]:
    """Every report on disk by its week-ending date, oldest first."""
    return {f.stem: load(f) for f in sorted((DATA / "reports").glob("*.json"))}


def image_path(sha: str, src: dict) -> Path:
    return IMAGES / f"{sha}{src['ext']}"


def git(*args: str, check: bool = True) -> str:
    """What git prints. It raises when git fails, unless `check` is off: then the answer is empty."""
    quiet = None if check else subprocess.DEVNULL
    done = subprocess.run(
        ["git", *args],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=quiet,
        encoding="utf-8",
        check=check,
        timeout=150,
    )
    return done.stdout.rstrip("\n")
