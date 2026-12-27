"""The one way an address is asked, against answers the test lines up."""

import io
import urllib.error
import urllib.request
from email.message import Message

import pytest
from sbo import web

URL = "https://example.invalid/x"


def refusal(status: int) -> urllib.error.HTTPError:
    return urllib.error.HTTPError(URL, status, "no", Message(), io.BytesIO(b"why"))


@pytest.mark.parametrize(
    "answers, given, pauses",
    [
        ([404], (404, b"why"), []),  # a status under 500 is an answer
        ([503, TimeoutError(), 403], (403, b"why"), [5, 10]),
        ([429, 404], (404, b"why"), [5]),  # one the caller wants asked again
        ([503, 503, OSError("reset")], None, [5, 10, 15]),
    ],
)
def test_no_answer_is_asked_again_after_a_longer_pause_and_then_given_up(monkeypatch, answers, given, pauses):
    left = list(answers)
    slept: list[float] = []

    def answer(*args, **options):
        a = left.pop(0)
        raise refusal(a) if isinstance(a, int) else a

    monkeypatch.setattr(urllib.request, "urlopen", answer)
    monkeypatch.setattr(web.time, "sleep", slept.append)

    def ask():
        return web.ask(urllib.request.Request(URL), tries=3, pause=5, timeout=1, again=(429,))

    if given:
        assert ask() == given
    else:
        with pytest.raises(RuntimeError, match=f"no answer from {URL}: reset"):
            ask()
    assert slept == pauses and not left
