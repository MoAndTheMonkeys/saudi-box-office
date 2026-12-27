"""The $20 stop on the paid reads. Before a paid call its worst case is priced, and the call is refused
when it could take the calendar month past the cap; after it, what the provider says the call used is priced and
recorded. Every expected dollar figure here is worked out by hand from the published prices."""

import datetime as dt
import subprocess
import sys

import pytest
from anthropic.types import CacheCreation
from anthropic.types import Usage as ClaudeUsage
from openai.types.responses import ResponseUsage
from openai.types.responses.response_usage import (
    InputTokensDetails,
    InputTokensDetailsCacheWriteTokensDetails,
    OutputTokensDetails,
)
from sbo import extractor, spend, store
from world import spent_already

DEC = dt.datetime(2026, 12, 11, 6, 10, tzinfo=dt.UTC)
JAN = dt.datetime(2027, 1, 1, 0, 5, tzinfo=dt.UTC)
OPUS, ASTRA = "claude-opus-5-5", "gpt-6.2-astra"
# At Opus 5.5's prices: $0.06 of input and $0.06 of output
USED = spend.Usage(input=15_000, output=3_000, cache_read=0, cache_write=0, cache_write_long=0)


@pytest.fixture(autouse=True)
def december(monkeypatch):
    monkeypatch.setattr(spend, "now", lambda: DEC)


def refused(worst: float, says: str | None = None) -> None:
    with pytest.raises(spend.CapReached, match=says), spend.paid(OPUS, worst, "refused"):
        pytest.fail("the call was made")


def test_a_paid_call_is_recorded_with_its_tokens_and_cost():
    spent_already(5.0, DEC)
    with spend.paid(OPUS, 0.5, "abababababab.a") as bill:
        bill(USED)
    tokens = dict(input_tokens=15_000, output_tokens=3_000, cache_read_tokens=0, cache_write_tokens=0)
    call = dict(at="2026-12-11T06:10:00Z", model=OPUS, read="abababababab.a", usd=0.12)
    assert store.load(spend.ledger(DEC))[-1] == tokens | call | dict(cache_write_long_tokens=0)
    assert spend.spent(DEC) == pytest.approx(5.12)


def test_a_paid_call_that_could_take_the_month_past_the_cap_is_not_made(monkeypatch):
    spent_already(19.5, DEC)
    with spend.paid(OPUS, 0.5, "x"):  # $20.00 at its worst: up to the cap, not past it
        pass
    spent_already(19.51, DEC)
    refused(0.5, r"cap of \$20 a month.*\$19\.51 recorded.*up to \$0\.50")
    assert spend.spent(DEC) == 19.51
    monkeypatch.setattr(spend, "now", lambda: JAN)  # a new month starts at zero
    with spend.paid(OPUS, 0.5, "x") as bill:
        bill(USED)
    assert (spend.spent(JAN), spend.spent(DEC)) == (pytest.approx(0.12), 19.51)


def test_the_calls_still_waiting_for_their_answer_count_toward_the_cap():
    spent_already(18.8, DEC)
    with spend.paid(OPUS, 0.5, "x"), spend.paid(OPUS, 0.5, "y"):  # $19.80 if both cost their worst
        refused(0.5, r"\$1\.00 on calls still running")
        assert spend.spent(DEC) == 18.8
    with spend.paid(OPUS, 0.5, "z"):  # both ended with no answer: they cost nothing and hold nothing back
        pass


SECOND = """
import datetime as dt, sys
from pathlib import Path
from sbo import spend
spend.__dict__.update(LEDGER=Path(sys.argv[1]), now=lambda: dt.datetime(2026, 12, 11, tzinfo=dt.UTC))
try:
    with spend.paid("test", 0.8, "second"):
        sys.exit("over budget")
except spend.CapReached:
    pass
"""


def test_another_process_cannot_spend_a_reserved_amount():
    spent_already(19, DEC)
    with spend.paid(OPUS, 0.8, "first") as bill:
        ledger = str(spend.ledger(DEC).parent)
        subprocess.run([sys.executable, "-c", SECOND, ledger], check=True, timeout=60)
        bill(None)  # an answer that does not say what it used is recorded at the call's worst
    assert spend.spent(DEC) == 19.8


def test_a_timed_out_call_is_charged_at_its_worst():
    spent_already(19, DEC)
    with pytest.raises(TimeoutError), spend.paid(OPUS, 0.8, "uncertain"):
        raise TimeoutError("answer lost")
    assert spend.spent(DEC) == 19.8
    refused(0.8)


def test_each_kind_of_token_is_priced_at_its_providers_published_price():
    claude = spend.anthropic_usage(
        ClaudeUsage(
            input_tokens=1_000,
            output_tokens=2_000,
            cache_read_input_tokens=3_000,
            cache_creation_input_tokens=4_000,
            cache_creation=CacheCreation(ephemeral_5m_input_tokens=3_000, ephemeral_1h_input_tokens=1_000),
        )
    )
    assert claude == dict(
        input=1_000, output=2_000, cache_read=3_000, cache_write=3_000, cache_write_long=1_000
    )
    # Opus 5.5, per million tokens: $4 in, $20 out, $0.20 a cache read, $5 a 5-minute write, $8 a 1-hour write
    assert spend.cost(OPUS, claude) == pytest.approx(0.004 + 0.04 + 0.0006 + 0.015 + 0.008)
    written = InputTokensDetailsCacheWriteTokensDetails(ttl_30m_tokens=3_000, ttl_12h_tokens=4_000)
    gpt = spend.openai_usage(  # OpenAI's own example: 12,000 in, of which 4,000 read and 7,000 written
        ResponseUsage(
            input_tokens=12_000,
            input_tokens_details=InputTokensDetails(
                cached_tokens=4_000, cache_write_tokens=7_000, cache_write_tokens_details=written
            ),
            output_tokens=500,
            output_tokens_details=OutputTokensDetails(reasoning_tokens=200),
            total_tokens=12_500,
        )
    )
    assert gpt == dict(input=1_000, output=500, cache_read=4_000, cache_write=3_000, cache_write_long=4_000)
    # GPT-6.2 Astra: $8 in, $40 out, $0.40 a cache read, $10 a 30-minute write, $20 a 12-hour write
    assert spend.cost(ASTRA, gpt) == pytest.approx(0.008 + 0.02 + 0.0016 + 0.03 + 0.08)


def test_a_calls_worst_case_is_its_input_at_the_dearest_input_price_and_all_the_output_it_allows():
    # Opus 5.5: 20,000 in at $5 (a 5-minute cache write is dearer than plain input), 16,000 out at $20
    assert spend.worst_case(OPUS, 20_000, 16_000) == pytest.approx(0.10 + 0.32)
    # GPT-6.2 Astra: 10,000 in at a $10 cache write (OpenAI caches a prompt unasked), 16,000 out at $40
    assert spend.worst_case(ASTRA, 10_000, 16_000) == pytest.approx(0.10 + 0.64)


@pytest.mark.parametrize(
    "model, width, height, tokens",
    [
        (OPUS, 1000, 1000, 1_296),  # Anthropic's own table
        (OPUS, 3840, 2160, 4_784),  # scaled down to its limit
        (ASTRA, 1024, 1024, 1_229),  # OpenAI's own examples
        (ASTRA, 4096, 512, 2_458),
    ],
)
def test_an_image_costs_at_most_what_its_providers_published_rule_says(model, width, height, tokens):
    assert spend.image_tokens(model, width, height) == tokens


def test_every_model_a_paid_key_can_call_has_a_price():
    on_openai = {r["model"] for r in extractor.ROLES.values() if not r["model"].startswith("claude")}
    assert on_openai | set(extractor.FALLBACK.values()) <= set(spend.PRICES)
