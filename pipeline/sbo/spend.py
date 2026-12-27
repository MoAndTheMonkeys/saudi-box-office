"""The spend ledger and the $20 stop: what the reads on the paid keys cost each calendar month.

Before a paid call, its worst case is priced: its input at the dearest input price it can be billed at, and all the
output it allows. When the month's recorded spend, the worst cases of the calls still waiting for an answer and this
one would pass CAP_USD, the call is not made (CapReached): the read fails and its week is held. After the call, what
the provider says it used is priced and recorded. A call through the gateway is billed there, and is neither
counted nor stopped.

The ledger is one JSON file per calendar month (UTC), store/spend/<YYYY-MM>.json, outside git: a list of the paid
calls, each with its time, model, read, tokens by kind and cost in US dollars. A new month starts at zero.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import fcntl
import math
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import TYPE_CHECKING, NamedTuple, TypedDict

from . import store

if TYPE_CHECKING:
    from anthropic.types import Usage as ClaudeUsage
    from openai.types.responses import ResponseUsage

CAP_USD = 20.0
LEDGER = store.STORE / "spend"


class Price(NamedTuple):
    input: float
    output: float
    cache_read: float
    cache_write: float
    cache_write_long: float


# US dollars per million tokens, read on 11 Dec 2026 from https://platform.claude.com/docs/en/about-claude/pricing
# and https://developers.openai.com/api/docs/pricing (short context: up to 272K input tokens), at the standard tier
# and global routing, since the reads ask for neither another tier nor a region. cache_write is a write at the default
# lifetime (5 minutes at Anthropic, 30 at OpenAI), cache_write_long at 1 hour or 12 hours.
PRICES = {
    "claude-opus-5-5": Price(4.00, 20.00, 0.20, 5.00, 8.00),
    "claude-fable-5-2": Price(8.00, 40.00, 0.20, 10.00, 16.00),
    "gpt-6.2-astra": Price(8.00, 40.00, 0.40, 10.00, 20.00),
}


class Usage(TypedDict):
    """What one call used, in tokens, by the price each kind is billed at."""

    input: int  # neither read from a cache nor written to one
    output: int  # thinking and reasoning included
    cache_read: int
    cache_write: int
    cache_write_long: int


class CapReached(RuntimeError):
    """A paid call that could take the month past CAP_USD, refused before it was made."""


@contextlib.contextmanager
def locked() -> Iterator[None]:
    LEDGER.mkdir(parents=True, exist_ok=True)
    with (LEDGER / ".lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield


def now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def ledger(day: dt.date) -> Path:
    return LEDGER / f"{day:%Y-%m}.json"


def spent(day: dt.date) -> float:
    """US dollars the paid reads have cost in the calendar month of `day`, as recorded."""
    return sum((c["usd"] for c in store.load(ledger(day), []) if "reservation" not in c), 0.0)


def cost(model: str, used: Usage) -> float:
    """What a call cost, in US dollars, from what its provider says it used."""
    p = PRICES[model]
    parts = (
        used["input"] * p.input,
        used["output"] * p.output,
        used["cache_read"] * p.cache_read,
        used["cache_write"] * p.cache_write,
        used["cache_write_long"] * p.cache_write_long,
    )
    return sum(parts) / 1_000_000


def worst_case(model: str, input_tokens: int, output_tokens: int) -> float:
    """The most a call can cost, in US dollars: every input token at the dearer of the input and cache-write prices
    (OpenAI writes a prompt to its cache unasked), and all the output the call allows."""
    p = PRICES[model]
    return (input_tokens * max(p.input, p.cache_write) + output_tokens * p.output) / 1_000_000


def image_tokens(model: str, width: int, height: int) -> int:
    """The most input tokens one image of this size can cost.

    Claude 4.7 and later: one token per 28 px square, at most 4,784 an image
    (https://platform.claude.com/docs/en/build-with-claude/vision). OpenAI: 1.2 tokens per 32 px square, before a
    resize that only ever lowers it; that is the rule OpenAI gives for its other current vision models, as it lists
    none for GPT-6.2 Astra (https://developers.openai.com/api/docs/guides/images-vision).
    """
    if model.startswith("claude"):
        return min(math.ceil(width / 28) * math.ceil(height / 28), 4_784)
    return math.ceil(math.ceil(width / 32) * math.ceil(height / 32) * 1.2)


def anthropic_usage(u: ClaudeUsage) -> Usage:
    """Anthropic's input_tokens already leaves out what was read from its cache or written to it."""
    long = u.cache_creation.ephemeral_1h_input_tokens if u.cache_creation else 0
    return Usage(
        input=u.input_tokens,
        output=u.output_tokens,
        cache_read=u.cache_read_input_tokens or 0,
        cache_write=(u.cache_creation_input_tokens or 0) - long,
        cache_write_long=long,
    )


def openai_usage(u: ResponseUsage) -> Usage:
    """OpenAI's input_tokens counts every input token, those read from its cache or written to it included."""
    d = u.input_tokens_details
    long = d.cache_write_tokens_details.ttl_12h_tokens if d.cache_write_tokens_details else 0
    return Usage(
        input=u.input_tokens - d.cached_tokens - d.cache_write_tokens,
        output=u.output_tokens,
        cache_read=d.cached_tokens,
        cache_write=d.cache_write_tokens - long,
        cache_write_long=long,
    )


def counted[T](read: Callable[[T], Usage], said: T | None) -> Usage | None:
    """What a paid call used, as `read` counts it from what its answer `said`, or None, so the call is billed at its
    worst case, when the answer does not say or leaves out a count. Neither SDK checks an answer: a count its types
    promise and the answer leaves out comes back as None (openai 3.65.0, anthropic 2.17.0)."""
    if said is None:
        return None
    try:
        used = read(said)
    except (AttributeError, TypeError):
        return None
    return used if all(isinstance(n, int) for n in used.values()) else None


@contextlib.contextmanager
def paid(model: str, worst: float, read: str) -> Iterator[Callable[[Usage | None], None]]:
    """One call on a paid key, for `read` (a read file's name, such as abababababab.a), or CapReached.

    Yields `bill`, which records what the call used, or its worst case when the answer does not say. A call that ends
    with no answer costs nothing, unless it timed out: that does not show the provider stopped working on it. The
    worst case stays reserved while the call runs, and a killed process leaves it so until someone reconciles the
    ledger with the provider.
    """
    at, reservation = now(), uuid.uuid4().hex
    path = ledger(at)
    entry: dict[str, object] = dict(at=f"{at:%Y-%m-%dT%H:%M:%SZ}", model=model, read=read)
    with locked():
        rows = store.load(path, [])
        running = sum(row["usd"] for row in rows if "reservation" in row)
        before = spent(at)
        if before + running + worst > CAP_USD:
            raise CapReached(
                f"the paid reads' cap of ${CAP_USD:.0f} a month: {at:%Y-%m} has ${before:.2f} recorded"
                + (f" and ${running:.2f} on calls still running" if running else "")
                + f", and this call could cost up to ${worst:.2f}"
            )
        store.save(path, [*rows, entry | dict(reservation=reservation, usd=worst)])

    def finish(*recorded: dict) -> None:
        with locked():
            rows = store.load(path, [])
            kept = [r for r in rows if r.get("reservation") != reservation]
            if len(kept) < len(rows):  # billed once only
                store.save(path, [*kept, *recorded])

    def bill(used: Usage | None) -> None:
        tokens = {f"{kind}_tokens": n for kind, n in (used or {}).items()}
        usd = worst if used is None else cost(model, used)
        finish(entry | tokens | dict(usd=round(usd, 6)))

    try:
        yield bill
    except (TimeoutError, ConnectionError):
        bill(None)
        raise
    except Exception as e:
        if type(e).__name__ in {"APITimeoutError", "APIConnectionError"}:  # as each provider's SDK says it
            bill(None)
        raise
    finally:
        finish()
