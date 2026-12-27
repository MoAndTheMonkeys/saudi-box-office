"""The private R2 bucket: every source image under sources/<sha256>.<ext>.

Needs CLOUDFLARE_API_TOKEN in the environment. An upload counts only
after the object has been read back and its hash matches, so a source in R2 is known to restore.
"""

from __future__ import annotations

import json
import os
import urllib.request

from . import store
from .web import ask

BUCKET = "saudi-box-office"
API = "https://api.cloudflare.com/client/v4"


def enabled() -> bool:
    return bool(os.environ.get("CLOUDFLARE_API_TOKEN"))


def _call(
    method: str, path: str, data: bytes | None = None, ctype: str = "application/json"
) -> tuple[int, bytes]:
    """Status and body; status 0 when Cloudflare never answered."""
    headers = {"Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}", "Content-Type": ctype}
    request = urllib.request.Request(API + path, data=data, method=method, headers=headers)
    try:
        return ask(request, tries=5, pause=5, timeout=600)
    except RuntimeError:
        return 0, b""


def _objects() -> str:
    """The address of the bucket's objects, under the account the token belongs to."""
    r = json.loads(_call("GET", "/accounts")[1] or b'{"success": false}')
    if not (r.get("success") and r.get("result")):
        raise RuntimeError(f"Cloudflare gave no account for the token: {r.get('errors') or r}")
    return f"/accounts/{r['result'][0]['id']}/r2/buckets/{BUCKET}/objects/"


def put(objects: str, sha: str, ext: str, data: bytes) -> bool:
    """Store one source and prove it restores. True only when the bytes read back have the same hash."""
    path = f"{objects}sources/{sha}{ext}"

    def stored() -> bool:
        status, back = _call("GET", path)
        return status == 200 and store.sha256(back) == sha

    if stored():
        return True
    _, said = _call("PUT", path, data, store.TYPES.get(ext, "application/octet-stream"))
    return bool(said) and bool(json.loads(said).get("success")) and stored()


def sync(man: dict) -> tuple[int, list[str]]:
    """Upload every source the manifest does not yet mark as stored. Returns (newly stored, hashes that failed).
    When Cloudflare gives the token no account, every one of them fails, and an `R2:` line says why."""
    todo = [sha for sha, s in man.items() if not s.get("r2")]
    if not todo:
        return 0, []
    try:
        objects = _objects()
    except RuntimeError as e:
        print(f"R2: {e}", flush=True)
        return 0, [sha[:12] for sha in todo]
    failed = []
    for sha in todo:
        path = store.image_path(sha, man[sha])
        if path.exists() and put(objects, sha, man[sha]["ext"], path.read_bytes()):
            man[sha]["r2"] = True
        else:
            failed.append(sha[:12])
    return len(todo) - len(failed), failed
