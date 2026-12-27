"""A pretend Commission site, for the tests of the fetcher."""

from sbo import fetcher, store

URLS = [f"https://film.moc.gov.sa/-/media/Files/Tickets/w{i:02d}.png" for i in range(52)]  # newest first


def picture(text: str) -> bytes:
    """Bytes that begin as a PNG file does, and differ by `text`."""
    return b"\x89PNG\r\n\x1a\n" + text.encode()


class Site:
    """Both pages list `listed`. `answers` says what an address answers: bytes
    (200), a status, or an exception for no answer at all."""

    def __init__(self, monkeypatch) -> None:
        self.patch = monkeypatch
        self.listed = list(URLS[:51])
        self.calls: list[tuple[bool, str]] = []
        self.answers: dict[str, bytes | int | Exception] = {u: picture(u) for u in URLS}
        monkeypatch.setattr(fetcher, "_context", lambda: None)
        monkeypatch.setattr(fetcher, "_get", self.get)
        monkeypatch.delenv("CLOUDFLARE_API_TOKEN", raising=False)
        monkeypatch.setenv("SBO_NO_R2", "1")

    def get(self, url, ctx, peek=False):
        """A peek (a ranged GET) at a present image answers 206 and its first bytes, as the real server does."""
        self.calls.append((peek, url))
        if url in fetcher.PAGES.values() and url not in self.answers:
            return 200, " ".join(f'<img src="{u}">' for u in self.listed).encode()
        a = self.answers[url]
        if isinstance(a, Exception):
            raise a
        if isinstance(a, int):
            return a, b""
        return (206, a[: fetcher.PEEK]) if peek else (200, a)

    def on(self, day: int) -> None:
        self.patch.setattr(fetcher, "now", lambda: f"2030-01-{day:02d}T09:00:00Z")

    def sha(self, url: str) -> str:
        return next(k for k, s in store.manifest().items() if url in s["urls"] + s.get("former_urls", []))

    def source(self, url: str) -> dict:
        return store.manifest()[self.sha(url)]
