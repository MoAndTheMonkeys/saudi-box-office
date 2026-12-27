"""One way to ask an address: a status under 500 is an answer, anything else is asked again."""

from __future__ import annotations

import contextlib
import ssl
import time
import urllib.error
import urllib.request

BROWSER = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
}


def ask(
    request: urllib.request.Request,
    *,
    tries: int,
    pause: float,
    timeout: float,
    context: ssl.SSLContext | None = None,
    again: tuple[int, ...] = (),
    limit: int | None = None,
) -> tuple[int, bytes]:
    """Status and body, at most `limit` bytes of it. A network error, a 5xx or a status in `again` is asked again
    after `pause` seconds, twice that, and so on; after the last try it raises RuntimeError."""
    err: Exception | None = None
    for n in range(1, tries + 1):
        try:
            with urllib.request.urlopen(request, timeout=timeout, context=context) as r:
                return r.status, r.read(limit)
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code not in again:
                body = b""
                with contextlib.suppress(OSError):
                    body = e.read()
                return e.code, body
            err = e
        except OSError as e:
            err = e
        time.sleep(pause * n)
    # without the query: TMDB takes its key there, and this text is logged
    raise RuntimeError(f"no answer from {request.full_url.split('?')[0]}: {err}")
