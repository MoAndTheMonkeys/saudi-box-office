"""Fetcher: find the report images on the Commission's two Box-Office pages and keep every new one.

`fetch()` stores each listed image it has no record of under its SHA-256 and writes the manifest (data/sources.json).
An image already held only gains its address. An address no longer listed is still asked, so the site knows when an
original is gone. data/fetch.json records two kinds of listed image, each with when it was first seen so: one that
will not download, and one that is not taken for a report. The watch names either after 30 hours.

An answer whose bytes are not an image (a firewall can answer an image's address with its own page and status 200) is
no answer: never a new source, never a revision, and what was known stays.

The Commission's server leaves out an intermediate certificate. It is added to the trust store here by name;
certificate checks are never turned off.
"""

from __future__ import annotations

import datetime as dt
import html
import os
import re
import ssl
import urllib.parse
import urllib.request
from pathlib import Path

from . import r2, store
from .web import BROWSER, ask

PAGES = {"ar": "https://film.moc.gov.sa/Box-Office", "en": "https://film.moc.gov.sa/en/Box-Office"}
# The rest of an image's address in the page's HTML. A name can hold a pair of brackets, "…-EXT-(1).png"; a bracket
# without its pair is the page's own, as in url(…).
IMAGE = r"(?:[^\"'()\s\\?]|\([^\"'()\s\\?]*\))+\.(?:png|jpe?g|avif|webp)"
RECHECK = 12  # each page's newest images are downloaded on every run: the Commission can replace one in place
FEWEST = 50  # fewer report images than this on a page: it changed shape, not its reports
PEEK = 32  # bytes asked of an image to learn whether it is there: enough to tell an image from a page
CERT = Path(__file__).resolve().parents[1] / "certs" / "ssl-com-tls-issuing-rsa-ca-r1.pem"


def _context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.load_verify_locations(CERT)
    return ctx


def _get(url: str, ctx: ssl.SSLContext, peek: bool = False) -> tuple[int, bytes]:
    """Status and body. `peek` asks for the first PEEK bytes only, to learn whether an image is still there.

    HEAD cannot tell: the Commission's server answers HEAD with 200 for an address that does not exist, while GET is
    sent on to its not-found page, which answers 404 (checked 11 Dec 2026). A ranged GET of a present image answers
    206 with those bytes (checked 11 Dec 2026 for bytes=0-0 and bytes=0-31).
    """
    headers = BROWSER | ({"Range": f"bytes=0-{PEEK - 1}"} if peek else {})
    request = urllib.request.Request(urllib.parse.quote(url, safe=":/%"), headers=headers)
    return ask(
        request, tries=2 if peek else 4, pause=4, timeout=60, context=ctx, limit=PEEK if peek else None
    )


def image(data: bytes) -> bool:
    """Whether the bytes begin as a PNG, JPEG, WebP or AVIF file does."""
    # an ISO file (ISO/IEC 14496-12): box size, "ftyp", major brand, version, other brands
    if data[4:8] == b"ftyp":
        end = min(int.from_bytes(data[:4]), len(data))
        return any(data[i : i + 4] in (b"avif", b"avis") for i in [8, *range(16, end, 4)])
    webp = data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return webp or data.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"))


def _not_the_image(status: int, data: bytes) -> str | None:
    """Why a download's answer is not the image, or None when it is."""
    if status != 200:
        return f"status {status}"
    if not data:
        return "status 200 with no bytes"
    return None if image(data) else "status 200 with bytes that are not an image"


def _seen(status: int, data: bytes) -> bool | None:
    """What an answer says of an image's address: it is there, gone (404 or 410), or None for nothing clear."""
    if status in (404, 410):
        return False
    return True if status in (200, 206) and image(data) else None


def _online(url: str, ctx: ssl.SSLContext) -> bool | None:
    try:
        return _seen(*_get(url, ctx, peek=True))
    except RuntimeError:
        return None


def now() -> str:
    return dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def report(url: str) -> bool:
    """Whether an image under /-/media/ is a report: in a Tickets folder, or named weekly-update-infographic-*
    anywhere (six reports of Aug and Sep 2024 sit at the media root, seen 11 Dec 2026)."""
    path = urllib.parse.urlsplit(url).path.lower()
    return "/tickets/" in path or path.rsplit("/", 1)[-1].startswith("weekly-update-infographic-")


def listed(ctx: ssl.SSLContext) -> tuple[dict[str, list[str]], set[str], set[str]]:
    """({report image address: [pages that list it]}, the newest addresses of each page, {every other image address
    under the pages' /-/media/}). A page lists its reports newest first."""
    out: dict[str, list[str]] = {}
    newest: set[str] = set()
    others: set[str] = set()
    for lang, page in PAGES.items():
        status, body = _get(page, ctx)
        if status != 200:
            raise RuntimeError(f"{page} answered {status}")
        origin = re.escape("{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(page)))
        media = rf"""(?:(?:{origin})|(?<![\w./:-]))/-/media/"""
        links = re.findall(media + IMAGE, body.decode("utf-8", "ignore"), re.I)
        every = [urllib.parse.urljoin(page, html.unescape(u)) for u in links]
        found = [u for u in every if report(u)]
        if len(found) < FEWEST:  # stop before marking every report as gone
            raise RuntimeError(f"{page} lists only {len(found)} report images")
        others |= {u for u in every if not report(u)}
        unique = list(dict.fromkeys(found))
        newest.update(unique[:RECHECK])
        for u in unique:
            out.setdefault(u, []).append(lang)
    return out, newest, others


class _Fetch:
    """One fetch: what it found new, and the listed images it could not download."""

    def __init__(self) -> None:
        self.ctx, self.man, self.stamp = _context(), store.manifest(), now()
        self.record = store.data("fetch")
        self.new: list[str] = []
        self.failing: dict[str, dict[str, str]] = {}

    def since(self, kind: str, url: str) -> str:
        return self.record.get(kind, {}).get(url, {}).get("since", self.stamp)

    def fail(self, url: str, why: str) -> None:
        self.failing[url] = dict(since=self.since("failing", url), why=why)

    def keep(self, data: bytes, url: str, ext: str, name: str, **more) -> tuple[str, bool]:
        """Record an image and store its bytes: (its hash, whether it is new). The manifest is saved each time, so
        what is done is kept if a later download fails."""
        sha = store.sha256(data)
        new = sha not in self.man
        if new:
            self.man[sha] = dict(ext=ext, bytes=len(data), name=name, urls=[], pages=[]) | more
            self.man[sha] |= dict(fetched_at=self.stamp, available=True, last_checked=self.stamp)
            self.new.append(sha)
        store.write(store.image_path(sha, self.man[sha]), data)
        self.man[sha]["urls"].append(url)
        store.put("sources", self.man)
        return sha, new

    def first(self, url: str) -> str | None:
        """Download an address we do not hold: the hash of its image. One that fails must not stop the others."""
        try:
            status, data = _get(url, self.ctx)
        except RuntimeError as e:
            print(e, flush=True)
            self.fail(url, str(e))
            return None
        if why := _not_the_image(status, data):
            print(f"listed but not downloadable ({why}): {url}", flush=True)
            self.fail(url, why)
            return None
        ext = Path(urllib.parse.urlparse(url).path).suffix.lower()
        sha, new = self.keep(data, url, ext, urllib.parse.unquote(url.rsplit("/", 1)[1]))
        if new:
            print(f"new source {sha[:12]} {self.man[sha]['name']}", flush=True)
        return sha

    def again(self, url: str, sha: str) -> tuple[str, bool | None]:
        """Download one of the newest again: (the hash now at its address, whether it is there). An image replaced in
        place is a revision, and both are kept."""
        try:
            status, data = _get(url, self.ctx)
        except RuntimeError as e:
            print(e, flush=True)
            status, data = 0, b""
        seen = _seen(status, data)
        if why := _not_the_image(status, data):
            self.fail(url, why)
            if status == 200 and data:
                print(f"answered 200 with bytes that are not an image: {url}", flush=True)
            return sha, seen
        if store.sha256(data) == sha:
            return sha, seen
        old = self.man[sha]
        old["urls"].remove(url)
        old.setdefault("former_urls", []).append(url)
        old["available"], old["last_checked"] = False, self.stamp
        revision, new = self.keep(data, url, old["ext"], old["name"], replaces=sha)
        if new:
            print(f"revised in place: {old['name']} is now {revision[:12]}", flush=True)
        return revision, seen


def fetch() -> tuple[list[str], list[str]]:
    """Bring the manifest up to date with the Commission's pages.

    Returns (the hashes of new sources, the listed images that would not download, which data/fetch.json records).
    Raises RuntimeError when a page does not answer or has changed shape, before anything changes, and when an
    image is not stored outside this box, after saving the rest.
    """
    this = _Fetch()
    man, stamp = this.man, this.stamp
    holder = {u: sha for sha, s in man.items() for u in s["urls"]}
    pages, newest, others = listed(this.ctx)
    for url, langs in pages.items():
        sha = holder.get(url)
        seen: bool | None = True
        if sha is None:
            sha = this.first(url)
            if sha is None:
                continue
        elif url in newest:
            sha, seen = this.again(url, sha)
        else:  # listed is not proof: ask the address itself
            seen = _online(url, this.ctx)
        man[sha]["pages"] = sorted({*man[sha]["pages"], *langs})
        if seen is not None:  # with no clear answer today the date last checked does not move
            man[sha]["available"], man[sha]["last_checked"] = seen, stamp
    known = {u for s in man.values() for u in [*s["urls"], *s.get("former_urls", [])]}
    unrecognised = {u: dict(since=this.since("unrecognised", u)) for u in sorted(others - known)}
    for u in unrecognised:
        print(f"listed, and not taken for a report: {u}", flush=True)
    store.put("fetch", dict(failing=this.failing, unrecognised=unrecognised))
    for s in man.values():  # held, but no longer listed anywhere: is the original still there?
        if s["urls"] and not pages.keys() & set(s["urls"]):
            answers = {_online(u, this.ctx) for u in s["urls"]}
            if True in answers or answers == {False}:  # a 403, a 429 or silence says nothing
                s["available"], s["last_checked"] = True in answers, stamp
    unsafe = _outside_this_box(man)
    store.put("sources", man)
    if unsafe:
        raise RuntimeError(f"{unsafe} image(s) are not stored outside this box (R2); the rest is saved")
    return this.new, sorted(this.failing)


def _outside_this_box(man: dict) -> int:
    """Store what R2 lacks, and count the images still on this box only: a new source is not proposed until its bytes
    are safe elsewhere. SBO_NO_R2=1 lets a deliberate local run go without."""
    if r2.enabled():
        stored, lost = r2.sync(man)
        print(f"R2: {stored} stored now, {len(lost)} failed {lost}", flush=True)
        return len(lost)
    unstored = sum(1 for s in man.values() if not s.get("r2"))
    if not unstored or os.environ.get("SBO_NO_R2"):
        return 0
    print(
        f"R2: no token in the environment, so {unstored} image(s) are not stored outside this box", flush=True
    )
    return unstored


def run() -> int:
    """The exit code tells the cycle what to do: 1 stops it, 3 leaves only failed downloads to try again."""
    try:
        new, stuck = fetch()
    except RuntimeError as e:
        print(f"fetch stopped: {e}")
        return 1
    held = store.manifest().values()
    online, never = sum(1 for s in held if s["available"]), sum(1 for s in held if not s["urls"])
    print(f"{len(new)} new sources; {len(held)} held, {online} online, {never} never seen online")
    if not stuck:
        return 0
    print(
        f"{len(stuck)} listed image(s) will not download; the rest is saved, and data/fetch.json records each"
    )
    return 3
