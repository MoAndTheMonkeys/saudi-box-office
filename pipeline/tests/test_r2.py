"""The R2 copy of every source: an upload counts only once the bytes read back from the bucket have the source's hash.
Nothing reaches Cloudflare: the bucket is a dict."""

import json
from collections.abc import Callable

import pytest
from sbo import r2, store

GOOD, OTHER = b"the bytes of one report image", b"the bytes of another"
ACCOUNT = dict(success=True, result=[dict(id="account")])


class Bucket:
    """R2's API. A PUT always answers success, and keeps what `keeps` makes of the bytes sent (None: nothing)."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.calls: list[str] = []
        self.keeps: Callable[[bytes], bytes | None] = lambda sent: sent
        self.accounts: bytes = json.dumps(ACCOUNT).encode()

    def __call__(self, method: str, path: str, data: bytes = b"", ctype: str = "") -> tuple[int, bytes]:
        if path == "/accounts":
            return 200, self.accounts
        self.calls.append(method)
        if method == "GET":
            return (200, self.objects[path]) if path in self.objects else (404, b"")
        if (kept := self.keeps(data)) is not None:
            self.objects[path] = kept
        return 200, b'{"success": true}'


@pytest.fixture
def bucket(monkeypatch, box):
    b = Bucket()
    monkeypatch.setattr(r2, "_call", b)
    return b


def held(*images: bytes) -> dict[str, dict]:
    """The manifest of these images, each with its file."""
    for data in images:
        store.write(store.IMAGES / f"{store.sha256(data)}.png", data)
    return {store.sha256(data): dict(ext=".png") for data in images}


@pytest.mark.parametrize("keeps", [lambda sent: sent[:-1], lambda sent: None], ids=["cut short", "nothing"])
def test_a_source_is_marked_stored_only_when_it_reads_back(bucket, keeps):
    bucket.keeps = lambda sent: sent if sent == GOOD else keeps(sent)
    man = held(GOOD, OTHER)
    assert r2.sync(man) == (1, [store.sha256(OTHER)[:12]])
    assert [s.get("r2") for s in man.values()] == [True, None]
    bucket.calls.clear()
    bucket.keeps = lambda sent: sent
    assert r2.sync(man) == (1, []) and bucket.calls == ["GET", "PUT", "GET"]  # the first is not asked again


def test_a_copy_already_whole_is_not_sent_again_and_a_damaged_one_is_replaced(bucket):
    r2.sync(held(GOOD))
    ((key, _),) = bucket.objects.items()
    assert store.sha256(GOOD) in key and key.startswith("/accounts/account/")
    bucket.calls.clear()
    assert r2.sync(held(GOOD)) == (1, []) and bucket.calls == ["GET"]
    bucket.objects[key] = GOOD[:-1]
    assert r2.sync(held(GOOD)) == (1, []) and bucket.objects[key] == GOOD


@pytest.mark.parametrize(
    "accounts, says",
    [
        (b'{"success": false, "errors": [{"message": "Authentication error"}]}', "Authentication error"),
        (b"", "'success': False"),  # no answer after every try
        (b'{"success": true, "errors": [], "result": []}', "'result': []"),  # a token that sees no account
    ],
)
def test_a_token_with_no_account_fails_every_source_on_an_r2_line(bucket, capsys, accounts, says):
    bucket.accounts = accounts
    man = held(GOOD)
    assert r2.sync(man) == (0, [store.sha256(GOOD)[:12]]) and "r2" not in man[store.sha256(GOOD)]
    said = capsys.readouterr().out
    assert said.startswith("R2: ") and says in said and not bucket.calls
