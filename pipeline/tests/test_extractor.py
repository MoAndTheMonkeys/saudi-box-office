"""The readers: through the gateway, or on the project's own keys, where each paid call goes through the spend
ledger and its $20 stop. No model is called: the readers, or the providers' libraries, are stand-ins."""

import datetime as dt
import io
import json
from types import SimpleNamespace

import anthropic
import openai
import pytest
from anthropic.types import Usage as ClaudeUsage
from openai.types.responses import ResponseUsage
from openai.types.responses.response_usage import InputTokensDetails, OutputTokensDetails
from PIL import Image
from sbo import extractor, spend, store
from world import WEEK, lost, read, spent_already

GOOD = read(WEEK)
SHA = "ab" * 32
NOW = dt.datetime(2026, 12, 11, 6, 10, tzinfo=dt.UTC)
OWN = {role: r["model"] for role, r in extractor.ROLES.items()}
STAND_IN = extractor.FALLBACK
ENV = dict(openai=extractor.OPENAI_KEY, one=extractor.KEYS[0], two=extractor.KEYS[1])
IMAGES = [("Image 1: the report header.", b"png")]


def png(width: int, height: int) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (width, height)).save(out, "PNG")
    return out.getvalue()


CROPS = dict(
    header=png(1400, 490),
    cards=[png(560, 2055)] * 10,
    strips=[png(2000, 700), png(2000, 1217), png(2000, 1217)],
    cut="std-1",
)


class Readers:
    """Both readers, the clock at NOW: every way answers but those in `down` (None is the gateway)."""

    def __init__(self, monkeypatch) -> None:
        self.env, self.answer = monkeypatch, GOOD
        self.calls: list[tuple[str, str | None]] = []
        self.down: set[str | None] = {None}
        monkeypatch.setattr(spend, "now", lambda: NOW)
        monkeypatch.setattr(extractor, "read_claude", self.read)
        monkeypatch.setattr(extractor, "read_openai", self.read)
        monkeypatch.setattr(extractor.time, "sleep", lambda s: None)
        for name in (*ENV.values(), extractor.READS):
            monkeypatch.delenv(name, raising=False)

    def given(self, *keys: str, gateway: bool = True) -> None:
        for k in keys:
            self.env.setenv(ENV[k], k)
        if not gateway:
            self.env.setenv(extractor.READS, "keys")

    def read(self, model, images, key=None, bill=None):
        self.calls.append((model, key))
        if key in self.down:
            raise RuntimeError("the key was refused" if key else "the gateway is down")
        if key:
            bill(spend.Usage(input=17_000, output=3_000, cache_read=0, cache_write=0, cache_write_long=0))
        else:
            assert bill is None  # a read through the gateway is never counted
        return self.answer, model

    def ask(self, role: str) -> tuple[dict, list]:
        """The read, and the calls made for it."""
        self.calls.clear()
        rec = extractor.get_read(SHA, role, CROPS)
        return rec, list(self.calls)


@pytest.fixture
def readers(monkeypatch, box) -> Readers:
    return Readers(monkeypatch)


def gateway(role: str) -> list:
    return [(OWN[role], None)] * 3


WAYS = {  # (role, the keys given, what is down): (how the read says it was made, its model, the calls)
    "the gateway answers": ("a", ["one"], set(), None, OWN["a"], gateway("a")[:1]),
    "the gateway is down": (
        "b",
        ["two"],
        {None},
        "anthropic-api",
        STAND_IN["b"],
        [*gateway("b"), (STAND_IN["b"], "two")],
    ),
    "the first key fails too": (
        "a",
        ["one", "two"],
        {None, "one"},
        "anthropic-api",
        STAND_IN["a"],
        [*gateway("a"), (STAND_IN["a"], "one"), (STAND_IN["a"], "two")],
    ),
    "read B stays with its own model first": (
        "b",
        ["openai", "one"],
        {None},
        "openai-api",
        OWN["b"],
        [*gateway("b"), (OWN["b"], "openai")],
    ),
    "and goes to Claude when OpenAI fails": (
        "b",
        ["openai", "one"],
        {None, "openai"},
        "anthropic-api",
        STAND_IN["b"],
        [*gateway("b"), (OWN["b"], "openai"), (STAND_IN["b"], "one")],
    ),
}


@pytest.mark.parametrize("case", WAYS)
def test_a_read_is_made_by_the_first_way_that_answers_and_says_which(readers, case):
    role, keys, readers.down, via, model, calls = WAYS[case]
    readers.given(*keys)
    spent_already(15.0, NOW)  # read B by GPT-6.2 Astra on these crops costs up to $0.76: the month has room
    rec, made = readers.ask(role)
    assert (rec.get("via"), rec["model"], rec["complete"], made) == (via, model, True, calls)
    assert store.load(extractor.read_path(SHA, role)) == rec


def test_with_no_way_left_the_read_fails_and_nothing_is_kept(readers):
    with pytest.raises(RuntimeError, match="the gateway is down"):
        readers.ask("b")
    readers.given(gateway=False)
    readers.calls.clear()
    with pytest.raises(RuntimeError, match="no key is given"):
        extractor.get_read(SHA, "a", CROPS)
    assert readers.calls == [] and not (store.DATA / "reads").exists()


def test_a_stand_ins_read_is_paid_for_once_and_replaced_when_the_gateway_answers(readers):
    readers.given("one")
    first, _ = readers.ask("b")
    assert readers.ask("b") == (first, gateway("b"))  # the gateway is asked again, the key is not
    readers.down = set()
    back, _ = readers.ask("b")
    assert back["model"] == OWN["b"] and "via" not in back


def test_a_stand_ins_whole_read_is_not_replaced_by_an_answer_that_is_not_whole(readers):
    readers.given("one")
    first, _ = readers.ask("b")
    readers.down, readers.answer = set(), lost(GOOD, 4)
    for runs in range(2, extractor.RUNS + 1):
        assert readers.ask("b")[0] == first | dict(runs=runs)
    assert readers.ask("b") == (first | dict(runs=extractor.RUNS), [])  # its own model had its chances


def test_on_the_keys_read_b_goes_back_to_its_own_model_once_openai_answers(readers):
    readers.given("openai", "one", gateway=False)
    readers.down = {"openai"}
    first, _ = readers.ask("b")
    assert (first["model"], first["via"]) == (STAND_IN["b"], "anthropic-api")
    assert readers.ask("b") == (first, [(OWN["b"], "openai")])  # Claude is not paid twice
    readers.down = set()
    back, made = readers.ask("b")
    assert (back["model"], back["via"], made) == (OWN["b"], "openai-api", [(OWN["b"], "openai")])
    assert readers.ask("b") == (back, [])


def test_a_paid_read_is_recorded_in_the_months_ledger(readers):
    readers.given("one")
    spent_already(2.0, NOW)
    readers.ask("a")
    paid = store.load(spend.ledger(NOW))[-1]
    # Opus 5.5: 17,000 tokens in at $4 and 3,000 out at $20 a million
    assert (paid["model"], paid["read"], paid["usd"]) == (
        STAND_IN["a"],
        f"{SHA[:12]}.a",
        pytest.approx(0.128),
    )
    assert spend.spent(NOW) == pytest.approx(2.128)


CAP = r"CapReached: the paid reads' cap of \$20 a month"  # the runbook takes a FAILED line with it for the $20 stop


def test_a_paid_read_that_could_pass_the_cap_is_not_made(readers):
    readers.given("one", "two")
    spent_already(19.75, NOW)  # read A by Opus 5.5 on these crops costs up to $0.42
    with pytest.raises(RuntimeError, match="read a: " + CAP):
        readers.ask("a")
    assert readers.calls == gateway("a") and spend.spent(NOW) == 19.75
    readers.down = set()
    assert "via" not in readers.ask("a")[0] and spend.spent(NOW) == 19.75  # the gateway costs nothing


def test_the_cap_is_named_though_a_later_key_fails_another_way(readers, monkeypatch):
    # read B's Claude model at Opus 5.5's prices, as a price cut would make it: up to $0.38 on these crops, where
    # GPT-6.2 Astra costs up to $0.76, so the cap refuses the OpenAI call and not Claude's
    monkeypatch.setitem(spend.PRICES, STAND_IN["b"], spend.PRICES["claude-opus-5-5"])
    readers.given("openai", "one")
    readers.down = {None, "one"}
    spent_already(19.5, NOW)
    with pytest.raises(RuntimeError, match="read b: " + CAP):
        readers.ask("b")
    assert readers.calls == [*gateway("b"), (STAND_IN["b"], "one")]


@pytest.mark.parametrize("keys", [["openai", "one"], ["one"]], ids=["its own model", "a stand-in"])
def test_an_incomplete_read_is_asked_again_and_left_for_a_person_after_three(readers, keys, sbo):
    store.put("sources", {SHA: dict(name="x.png", ext=".png")})
    store.write(store.IMAGES / f"{SHA}.png", b"")
    readers.env.setattr(extractor, "make_crops", lambda _: CROPS)
    readers.given(*keys, gateway=False)
    readers.answer = lost(GOOD, 10)
    for attempt in range(1, 5):
        code, out, _ = sbo("extract")
        assert attempt == 4 or (code == 1 and f"INCOMPLETE {SHA[:12]} read b, attempt {attempt}" in out)
    assert (code, out) == (0, "sources 1, needing work 0, failed 0\n") and len(readers.calls) == 6


def test_when_the_cutter_changes_only_an_image_that_is_cut_otherwise_is_read_again(readers, sbo):
    """Another Pillow writes the same crops with other bytes: nothing is paid for again."""
    store.put("sources", {SHA: dict(name="x.png", ext=".png")})
    store.write(store.IMAGES / f"{SHA}.png", b"")
    crops: dict = dict(CROPS)
    readers.env.setattr(extractor, "make_crops", lambda _: crops)
    readers.given("openai", "one", gateway=False)
    assert sbo("extract")[0] == 0 and len(readers.calls) == 2
    again = [(OWN["b"], "openai"), (OWN["a"], "one")]
    for change, asked in (dict(cards=[png(560, 2000)] * 10), []), (dict(cut="another design"), again):
        readers.env.setattr(extractor, "CROP_VERSION", extractor.CROP_VERSION + 1)
        crops |= change
        readers.calls.clear()
        assert sbo("extract")[1] == "sources 1, needing work 1, failed 0\n"
        assert sorted(readers.calls) == sorted(asked)
        assert sbo("extract")[1] == "sources 1, needing work 0, failed 0\n"  # and no source is cut again


def test_a_stand_ins_read_of_the_same_crops_is_not_bought_again_when_the_cutter_changes(readers):
    readers.given("one", gateway=False)
    first, _ = readers.ask("b")
    readers.env.setattr(extractor, "CROP_VERSION", extractor.CROP_VERSION + 1)
    assert readers.ask("b") == (first | dict(crop_version=extractor.CROP_VERSION), [])


@pytest.fixture
def library(monkeypatch):
    """Both providers' libraries: what each client was built with, what it was asked, and the answer either gives."""
    seen = SimpleNamespace(built=[], asked=[], answer={})

    class Client:
        def __init__(self, **options):
            seen.built.append(options)
            self.messages = self.responses = self

        def create(self, **request):
            seen.asked.append(request)
            return SimpleNamespace(model=request["model"], **seen.answer)

    def answers(rd, claude=None, gpt=None, cut_short=False) -> None:
        """An answer by both providers' names, `usage` told apart by the client that reads it."""
        text = json.dumps(rd)
        seen.answer = dict(
            stop_reason="max_tokens" if cut_short else "end_turn",
            content=[SimpleNamespace(type="text", text=text)],
            status="incomplete" if cut_short else "completed",
            output_text=text,
        )
        seen.usage = dict(read_claude=claude, read_openai=gpt)

    def ask(name: str, **options):
        seen.answer["usage"] = seen.usage[name]
        model = "claude-opus-5-5" if name == "read_claude" else "gpt-6.2-astra"
        return getattr(extractor, name)(model, IMAGES, **options)

    seen.answers, seen.ask = answers, ask
    monkeypatch.setattr(anthropic, "Anthropic", Client)
    monkeypatch.setattr(openai, "OpenAI", Client)
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://gateway.invalid")
    monkeypatch.setenv("ANTHROPIC_AUTH_TOKEN", "gateway")
    return seen


def test_an_answer_cut_short_on_a_paid_key_is_billed_before_the_read_fails(library):
    gpt = ResponseUsage(
        input_tokens=9_000,
        input_tokens_details=InputTokensDetails(cached_tokens=0, cache_write_tokens=9_000),
        output_tokens=16_000,
        output_tokens_details=OutputTokensDetails(reasoning_tokens=15_500),
        total_tokens=25_000,
    )
    library.answers(GOOD, ClaudeUsage(input_tokens=17_000, output_tokens=16_000), gpt, cut_short=True)
    billed: list = []
    for name, says in ("read_claude", "stop_reason=max_tokens"), ("read_openai", "status=incomplete"):
        with pytest.raises(RuntimeError, match=says):
            library.ask(name, key="k", bill=billed.append)
    assert billed == [
        dict(input=17_000, output=16_000, cache_read=0, cache_write=0, cache_write_long=0),
        dict(input=0, output=16_000, cache_read=0, cache_write=9_000, cache_write_long=0),
    ]


def test_a_paid_answer_that_leaves_out_a_count_is_billed_at_its_worst_and_its_read_kept(library, monkeypatch):
    """Neither library checks an answer: a count its types promise and the answer leaves out comes back as None."""
    library.answers(
        GOOD,
        ClaudeUsage.construct(
            input_tokens=17_000, output_tokens=3_000, cache_creation=dict(ephemeral_5m_input_tokens=0)
        ),
        ResponseUsage.construct(
            input_tokens=9_000,
            input_tokens_details=dict(cached_tokens=0),
            output_tokens=3_000,
            output_tokens_details=dict(reasoning_tokens=2_500),
            total_tokens=12_000,
        ),
    )
    monkeypatch.setattr(spend, "now", lambda: NOW)
    for name, model, worst in (
        ("read_claude", "claude-opus-5-5", 0.42),
        ("read_openai", "gpt-6.2-astra", 0.76),
    ):
        with spend.paid(model, worst, "x") as bill:
            assert library.ask(name, key="k", bill=bill)[0] == GOOD
    assert [c["usd"] for c in store.load(spend.ledger(NOW))] == [0.42, 0.76]


def test_only_a_paid_call_is_sent_once_and_its_output_limited_to_what_its_worst_case_is_priced_at(library):
    """A paid request that timed out may still be billed. No gateway read of OpenAI's model was asked with a limit, and
    whether the gateway passes one on is not known."""
    library.answers(GOOD)
    for name in ("read_claude", "read_openai"):
        library.ask(name, key="k")
        library.ask(name)
    assert [b.get("max_retries", "the library's") for b in library.built] == [0, "the library's"] * 2
    limits = [a.get("max_tokens", a.get("max_output_tokens")) for a in library.asked]
    assert limits == [*[extractor.MAX_TOKENS] * 3, openai.omit]
    assert [str(b["base_url"]).startswith("http://gateway.invalid") for b in library.built] == [
        False,
        True,
    ] * 2
