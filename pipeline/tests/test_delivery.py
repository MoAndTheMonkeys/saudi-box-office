"""The release's identity and its public proof, against a site that is a dict."""

import json

import pytest
from sbo import delivery, store

WEEKLY = {"state": "published", "end_date": "2026-12-12"}


def test_a_release_changes_with_what_the_site_shows_and_not_with_a_check_of_the_pages(monkeypatch, box):
    monkeypatch.setattr(delivery, "site_tree", lambda: "abc")

    def after(name: str, record) -> str:
        store.put(name, record)
        return delivery.fingerprint()

    first = after("sources", {"hash": {"last_checked": "yesterday", "available": True}})
    assert after("sources", {"hash": {"last_checked": "today", "available": True}}) == first
    assert after("fetch", {"failing": {}}) == first
    seen = [first, after("sources", {"hash": {"last_checked": "today", "available": False}})]
    seen += [after("reports/week", WEEKLY), after("review", {"open": [{"kind": "correction"}]})]
    monkeypatch.setattr(delivery, "site_tree", lambda: "def")
    seen.append(delivery.fingerprint())
    assert len(set(seen)) == 5


def test_the_public_proof_covers_every_download_and_page(tmp_path):
    site = {f"/data/{name}": name.encode() for name in delivery.DOWNLOADS}
    for path, body in site.items():
        store.write(tmp_path / path.lstrip("/"), body)
    proof = delivery.stamp(tmp_path, "abc", "commit")
    site["/data/release.json"] = json.dumps(proof).encode()
    page = b'<meta name="sbo-release" content="abc">'
    site |= {f"/{page_}/": page for page_ in ("en", "ar", "en/compare", "ar/compare")}
    assert delivery.verify(site.__getitem__, "abc") == proof
    for path in site:
        with pytest.raises(ValueError):
            delivery.verify((site | {path: b"old version"}).__getitem__, "abc")
    with pytest.raises(ValueError):
        delivery.verify(site.__getitem__, "next")
