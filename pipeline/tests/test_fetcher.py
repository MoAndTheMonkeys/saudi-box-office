"""The fetcher against a pretend Commission site, and against a local server that answers as the real one does."""

import http.server
import re
import threading
from typing import ClassVar

import pytest
from commission import URLS, Site, picture
from sbo import fetcher, r2, store


@pytest.fixture
def site(monkeypatch, box) -> Site:
    return Site(monkeypatch)


def recorded(kind: str = "failing") -> dict:
    """data/fetch.json, as the watch reads it."""
    return store.data("fetch")[kind]


def test_the_first_fetch_keeps_every_listed_image_and_the_next_finds_nothing_new(site):
    new, stuck = fetcher.fetch()
    man = store.manifest()
    assert (len(new), len(man), stuck) == (51, 51, [])
    for sha, s in man.items():
        assert s["available"] and s["pages"] == ["ar", "en"]
        assert store.image_path(sha, s).read_bytes() == site.answers[s["urls"][0]]
    assert fetcher.fetch() == ([], [])


SILENT, GONE = RuntimeError("no answer"), 404
ANSWERS = {  # what the image at this place answers on the second day: whether it is there, None for "says nothing"
    0: (SILENT, None),  # 0 to 11 are the newest, downloaded again
    1: (GONE, False),
    2: (503, None),
    5: (None, True),  # unchanged
    6: (b"<html>Request Rejected</html>", None),  # a firewall's page, with status 200
    20: (403, None),  # older ones are only peeked at
    21: (410, False),
    22: (SILENT, None),
    23: (b"<html>Request Rejected</html>", None),
    30: (None, True),
    50: (429, None),  # 50 is no longer listed: its own address is asked
}


def test_only_a_clear_answer_changes_what_is_known_about_an_address(site):
    fetcher.fetch()
    before = store.manifest()
    site.answers |= {URLS[i]: a for i, (a, _) in ANSWERS.items() if a is not None}
    site.listed[50] = URLS[51]
    site.on(1)
    site.calls.clear()
    fetcher.fetch()
    for i, (_, there) in ANSWERS.items():
        s, was = site.source(URLS[i]), before[site.sha(URLS[i])]
        new = (was["available"], was["last_checked"]) if there is None else (there, "2030-01-01T09:00:00Z")
        assert (s["available"], s["last_checked"], s["urls"]) == (*new, was["urls"]), i
    assert len(store.manifest()) == 52  # the firewall's page is neither a new source nor a revision
    assert (True, URLS[30]) in site.calls and (False, URLS[30]) not in site.calls
    for answer, there in ((SILENT, True), (GONE, False)):
        site.answers[URLS[50]] = answer
        fetcher.fetch()
        assert site.source(URLS[50])["available"] is there


def test_an_image_replaced_at_its_address_is_a_new_source_and_both_are_kept(site):
    fetcher.fetch()
    old = site.sha(URLS[3])
    site.answers[URLS[3]] = picture("a corrected image")
    (new,), _ = fetcher.fetch()
    man = store.manifest()
    assert (man[new]["replaces"], man[new]["urls"]) == (old, [URLS[3]])
    assert (man[old]["urls"], man[old]["former_urls"], man[old]["available"]) == ([], [URLS[3]], False)
    assert [store.sha256(store.image_path(sha, man[sha]).read_bytes()) for sha in (old, new)] == [old, new]


def test_a_run_fails_until_every_image_is_stored_outside_this_box(site, sbo):
    """docs/weekly-run.md, step 1: the R2 line stops the run, and what was fetched is kept."""
    site.patch.delenv("SBO_NO_R2")
    for _ in range(2):  # nothing is new the second time, and the images are still on this box only
        code, out, _ = sbo("fetch")
        assert code == 1 and "R2: no token in the environment, so 51 image(s)" in out
    site.patch.setenv("CLOUDFLARE_API_TOKEN", "expired")
    site.patch.setattr(r2, "_call", lambda *a: (0, b""))
    code, out, _ = sbo("fetch")
    assert code == 1 and "R2: 0 stored now, 51 failed" in out and "the rest is saved" in out
    assert len(store.manifest()) == 51 and not any(s.get("r2") for s in store.manifest().values())
    site.patch.setattr(r2, "put", lambda *a: True)
    site.patch.setattr(r2, "_objects", lambda: "objects/")
    assert sbo("fetch")[0] == 0
    site.patch.delenv("CLOUDFLARE_API_TOKEN")
    assert sbo("fetch")[0] == 0  # marked as stored: a later run without the token has nothing to say


def test_a_listed_image_that_will_not_download_is_recorded_until_it_does_or_is_no_longer_listed(site, sbo):
    late, other = URLS[51], URLS[51].replace("w51", "x51")
    site.listed += [late, other]
    site.answers |= {late: 404, other: 404}
    site.on(1)
    code, out, _ = sbo("fetch")
    assert code == 3 and "2 listed image(s) will not download" in out and len(store.manifest()) == 51
    since = "2030-01-01T09:00:00Z"
    assert recorded() == {u: dict(since=since, why="status 404") for u in (late, other)}
    site.on(2)
    site.answers |= {late: RuntimeError("timed out"), other: b"<html>Request Rejected</html>"}
    assert sbo("fetch")[0] == 3
    assert recorded() == {
        late: dict(since=since, why="timed out"),
        other: dict(since=since, why="status 200 with bytes that are not an image"),
    }
    site.listed.remove(other)
    site.answers[late] = picture("the image at last")
    assert sbo("fetch")[0] == 0 and recorded() == {}


@pytest.mark.parametrize("broken", [503, SILENT, "changed its shape", "holds other images"])
def test_a_page_that_fails_or_changed_shape_stops_the_fetch_before_anything_changes(site, sbo, broken):
    fetcher.fetch()
    before = store.manifest()
    site.on(1)
    if isinstance(broken, str):
        site.listed = site.listed[:7]
        if "other" in broken:
            site.listed += [URLS[0].replace("Files/Tickets/w", f"Banners/{i}") for i in range(60)]
    else:
        site.answers[fetcher.PAGES["en"]] = broken
    code, out, _ = sbo("fetch")
    assert code == 1 and "fetch stopped: " in out and store.manifest() == before
    assert not isinstance(broken, str) or "lists only 7 report images" in out


def test_a_report_outside_the_tickets_folder_is_fetched_and_any_other_image_only_recorded(site):
    media = "https://film.moc.gov.sa/-/media/"
    root = media + "weekly-update-infographic-Aug-w2.png"  # a 2024 report, held with no address
    newer, banner = media + "Files/weekly-update-infographic-Dec-w2.png", media + "Banners/autumn.png"
    site.answers |= {root: picture("Aug-w2"), newer: picture("Dec-w2")}
    held = store.sha256(picture("Aug-w2"))
    never = dict(fetched_at=None, available=None, last_checked=None)
    store.put("sources", {held: dict(ext=".png", bytes=1, name="x.png", urls=[], pages=[]) | never})
    site.listed += [root, newer, banner]
    site.on(1)
    new, stuck = fetcher.fetch()
    man = store.manifest()
    assert (man[held]["urls"], man[held]["available"]) == ([root], True)  # its official address
    assert (len(new), stuck) == (52, []) and held not in new and site.sha(newer) in new
    assert banner not in {url for _, url in site.calls}
    for _ in range(2):  # it says since when
        assert recorded("unrecognised") == {banner: dict(since="2030-01-01T09:00:00Z")}
        site.on(2)
        fetcher.fetch()
    site.listed.remove(banner)
    fetcher.fetch()
    assert recorded("unrecognised") == {}


def test_a_page_may_link_its_images_with_or_without_the_address_of_the_site(site):
    site.listed = [*URLS[:50], "/-/media/Tickets/NEW.png", "https://elsewhere.invalid/-/media/Tickets/x.png"]
    pages, newest, _ = fetcher.listed(fetcher._context())
    assert len(pages) == 51 and "https://film.moc.gov.sa/-/media/Tickets/NEW.png" in pages
    assert newest == set(URLS[: fetcher.RECHECK])


@pytest.mark.parametrize(
    "data, yes",
    [
        (picture("rest"), True),
        (b"\xff\xd8\xff\xe0\x00\x10JFIF\x00", True),
        (b"RIFF\x24\x08\x00\x00WEBPVP8 ", True),
        (b"\x00\x00\x00\x1cftypavif\x00\x00\x00\x00avifmif1miaf", True),
        (b"\x00\x00\x00\x1cftypmif1\x00\x00\x00\x00mif1avifmiaf", True),  # AVIF as a compatible brand
        (b"\x00\x00\x00\x18ftypheic\x00\x00\x00\x00mif1heic", False),  # another ISO file
        (b"<!DOCTYPE html><html><body>Request rejected</body></html>", False),
        (b"GIF89a\x01\x00", False),
        (b"", False),
    ],
)
def test_only_the_bytes_of_a_png_jpeg_webp_or_avif_are_an_image(data, yes):
    assert fetcher.image(data) is yes


class Commission(http.server.BaseHTTPRequestHandler):
    """Answers as the Commission's server did on 11 Dec 2026: HEAD says 200 for any address, a GET for a missing image
    is sent on (302) to a not-found page (404), and a GET for a range of a present one gets 206 and those bytes."""

    images: ClassVar[dict[str, bytes]] = {}
    listed: ClassVar[list[str]] = []
    asked: ClassVar[list[tuple[str, str | None]]] = []

    def log_message(self, *a):
        pass

    def do_HEAD(self):
        self.answer(200)

    def do_GET(self):
        part = self.headers.get("Range")
        self.asked.append((self.path, part))
        if self.path.endswith("Box-Office"):
            self.answer(200, " ".join(f'<img src="{p}">' for p in self.listed).encode())
        elif self.path not in self.images:
            self.answer(404) if self.path == "/404" else self.answer(302, Location="/404")
        elif part and (m := re.fullmatch(r"bytes=(\d+)-(\d+)", part)):
            self.answer(206, self.images[self.path][int(m[1]) : int(m[2]) + 1])
        else:
            self.answer(200, self.images[self.path])

    def answer(self, status: int, body: bytes = b"", **headers: str) -> None:
        self.send_response(status)
        for k, v in (headers | {"Content-Length": str(len(body))}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)


def test_an_image_the_real_server_no_longer_has_is_marked_gone_without_a_download(monkeypatch, box):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Commission)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    paths = [f"/-/media/Files/Tickets/w{i:02d}.png" for i in range(51)]
    Commission.images, Commission.listed = {p: picture(p * 1000) for p in paths}, list(paths)
    monkeypatch.setattr(fetcher, "PAGES", {"ar": base + "/Box-Office", "en": base + "/en/Box-Office"})
    monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
    monkeypatch.setenv("SBO_NO_R2", "1")
    try:
        assert len(fetcher.fetch()[0]) == 51
        del Commission.images[paths[30]], Commission.images[paths[50]]
        Commission.listed.remove(paths[50])
        Commission.asked.clear()
        fetcher.fetch()
    finally:
        server.shutdown()
        server.server_close()
    there = {s["name"]: s["available"] for s in store.manifest().values()}
    assert (there["w30.png"], there["w31.png"], there["w50.png"]) == (False, True, False)
    assert [part for path, part in Commission.asked if path == paths[31]] == [f"bytes=0-{fetcher.PEEK - 1}"]


def test_an_address_with_brackets_in_its_name_is_listed_whole_and_a_pages_own_bracket_is_not_part_of_it(site):
    """Six reports had no link to their source: a name such as "…-EXT-(1).png" was passed over."""
    media = "https://film.moc.gov.sa/-/media/Files/Tickets/"
    page = "".join(f'<img src="{u}">' for u in URLS) + f'<img src="{media}W1-(1).png">'
    page += f"<i style='background:url({media}W2.png)'></i>"
    for address in fetcher.PAGES.values():
        site.answers[address] = page.encode()
    pages, _, _ = fetcher.listed(fetcher._context())
    assert pages.keys() - set(URLS) == {f"{media}W1-(1).png", f"{media}W2.png"}
