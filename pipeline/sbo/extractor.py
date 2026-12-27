"""Extractor: two independent reads of every source, kept as raw transcriptions.

Read A is a Claude vision model on a header and ten single cards. Read B is a second provider's vision model on
three full-width strips, cut and scaled separately so the two reads share no prepared pixels. Neither sees the other.
A read is a transcription only: converting text to numbers and judging it is the reconciler's job. Reads are kept in
data/reads/<hash prefix>.<role>.json with what they were made from, so a rerun on unchanged inputs calls no model.

A read is asked of the gateway at ANTHROPIC_BASE_URL, which serves both providers, unless SBO_READS=keys. Then the
project's own keys make it, when they are in the environment: the same model at its own provider first, and for read B a second Claude model after that, which a later run replaces once the better way
answers. A read made on a key says so ("via"). Every call on a key goes through the spend ledger (spend.py): it is
not made when its worst case could take the month past the $20 cap, and what it used is recorded.
"""

from __future__ import annotations

import base64
import contextlib
import importlib
import io
import json
import os
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from . import spend, store
from .layout import COL_HALF, LAYOUTS, geometry
from .transcription import DATES, FIGS, HEAD, complete

with contextlib.suppress(ImportError):  # one held image is an AVIF, which this teaches PIL to open
    importlib.import_module("pillow_avif")

PROMPT_VERSION = "v1"
ROLES = {
    "a": dict(model="claude-opus-5-5", prep="cards"),
    "b": dict(model="gpt-6.2-astra", prep="strips"),
}
FALLBACK = {"a": "claude-opus-5-5", "b": "claude-fable-5-2"}  # the model when only Anthropic's API answers
KEYS = ("SBO_ANTHROPIC_KEY_1", "SBO_ANTHROPIC_KEY_2")
OPENAI_KEY = "SBO_OPENAI_KEY"
READS = "SBO_READS"  # "keys": the gateway is not asked
# Raise it when a layout is added, or the crop boxes or the scaling change: every source is then cut again, a read
# whose image is cut as before (`cut`) stands, and any other is asked again. 2: the layout wide2026.
CROP_VERSION = 2
GATEWAY_TRIES = 3
RUNS = (
    3  # an incomplete read is asked again on later runs until it was made this often, then left for a person
)


def _png(im: Image.Image) -> bytes:
    b = io.BytesIO()
    im.save(b, "PNG", compress_level=3)
    return b.getvalue()


# How each kind of crop is scaled: its width in pixels, and the filter
SCALED = dict(header=(1400, "LANCZOS"), cards=(560, "LANCZOS"), strips=(2000, "BICUBIC"))


def cut_of(name: str) -> str:
    """How an image in this layout is cut: the layout, and a hash of its boxes and of the scaling. Two crops of one
    image with the same cut show the same things. Their bytes can still differ, since another Pillow writes others."""
    lay = LAYOUTS[name]
    how = (lay.header, lay.row1, lay.row2, lay.columns, COL_HALF, SCALED)
    return f"{name}-{store.sha256(repr(how).encode())[:8]}"


def make_crops(data: bytes) -> dict:
    """{'header': png, 'cards': [10 png], 'strips': [header, row1, row2], 'cut': how} from one source image."""
    im = Image.open(io.BytesIO(data)).convert("RGB")
    w, h = im.size
    name = geometry(im)
    layout = LAYOUTS[name]
    bands = {
        band: im.crop((0, round(h * top), w, round(h * bottom)))
        for band, (top, bottom) in (("header", layout.header), ("row1", layout.row1), ("row2", layout.row2))
    }

    def scaled(part: Image.Image, kind: str) -> bytes:
        width, how = SCALED[kind]
        return _png(part.resize((width, round(part.height * width / part.width)), Image.Resampling[how]))

    cards = [
        row.crop((round(w * (c - COL_HALF)), 0, round(w * (c + COL_HALF)), row.height))
        for row in (bands["row1"], bands["row2"])
        for c in layout.columns
    ]
    return dict(
        header=scaled(bands["header"], "header"),
        cards=[scaled(c, "cards") for c in cards],
        strips=[scaled(b, "strips") for b in bands.values()],
        cut=cut_of(name),
    )


FIGURE_NOTE = (
    "Give each figure as text exactly as printed: the number, a space, then the unit printed beside it "
    "(for example '4.4 مليون', '77.6 ألف', '12.5M', '232K', or a bare number such as '40'). "
    "Keep every digit and the decimal point as printed. Do not convert, round or complete a figure."
)

INSTRUCTIONS = f"""You are transcribing a weekly Saudi box office report published by the Saudi Film Commission.
Read only what is printed. Never use what you know about a film to fill in or correct a value.

Header: the week label line (for example 'الأسبوع الأول من مايو' or 'Third Week of November'), the date range
printed with it, and three market figures: revenue, tickets sold and the number of films in cinemas.

Each of the ten film cards shows, top to bottom: the rank (1 to 10) on a plate, the poster, an age rating printed
under the poster on some reports (for example PG, PG12, PG15, R12, R15, R18, G), one country flag, the film title,
a week counter ('الأسبوع 4' or 'Week 4'), then four figures in this order: revenue this week, tickets sold this
week, total revenue since release, total tickets since release.

{FIGURE_NOTE}
Title: exactly as printed, in the script printed. Join a title printed on two lines with one space.
Country: the ISO 3166-1 alpha-2 code of the flag (SA, EG, US, IN, JP, GB, FR, KR ...). Use '??' if you cannot tell.
Rating: the code as printed, or an empty string when no rating is printed.
If you cannot read a field with confidence, still give your best reading and add the field's name to 'unsure'.
Return all ten cards, one entry per card, with the rank printed on that card."""
ASK = "Transcribe the header and all ten cards."


def _object(**fields: dict) -> dict:
    return {"type": "object", "properties": fields, "required": list(fields), "additionalProperties": False}


TEXT, WHOLE = {"type": "string"}, {"type": "integer"}
UNSURE = {"type": "array", "items": TEXT}
_CARD = _object(
    rank=WHOLE,
    title=TEXT,
    rating=TEXT,
    country=TEXT,
    week_in_release=WHOLE,
    **dict.fromkeys(FIGS, TEXT),
    unsure=UNSURE,
)
SCHEMA = _object(
    header=_object(**dict.fromkeys((*DATES, *HEAD), TEXT), unsure=UNSURE),
    entries={"type": "array", "items": _CARD},
)


def images_for(prep: str, crops: dict) -> list[tuple[str, bytes]]:
    if prep == "cards":
        said = ["the report header", *["one film card"] * 10]
        images = [crops["header"], *crops["cards"]]
    else:
        said = ["the report header", "the first row of five film cards", "the second row of five film cards"]
        images = crops["strips"]
    return [(f"Image {i}: {what}.", im) for i, (what, im) in enumerate(zip(said, images, strict=True), 1)]


# A read's output limit in tokens, thinking and reasoning included. read_openai sets it on a key only.
MAX_TOKENS = 16_000
# Tokens a provider adds to a request unseen (its own text about the answer's schema, the marks around each part).
# Neither Anthropic nor OpenAI publishes how many.
TEXT_SLACK = 2_000


def input_bound(model: str, images: list[tuple[str, bytes]]) -> int:
    """The most input tokens one read can be billed for: its text at one token per byte or fewer, plus TEXT_SLACK,
    and each image by its provider's published rule."""
    text = INSTRUCTIONS + json.dumps(SCHEMA) + ASK + "".join(label for label, _ in images)
    sizes = [Image.open(io.BytesIO(data)).size for _, data in images]
    return len(text.encode()) + TEXT_SLACK + sum(spend.image_tokens(model, w, h) for w, h in sizes)


Bill = Callable[[spend.Usage | None], None]
Images = list[tuple[str, bytes]]


def _account(key: str | None, provider: str) -> tuple[str, str, dict]:
    """(address, key, options) of a client: the provider's own address with `key`, or the gateway without one.

    A call on a key is sent once, not up to three times as the SDK would: a request that timed out on our side may
    still be billed, and the ledger prices one request and records only the answer that comes back. A failed call
    moves on to the next way, priced on its own.
    """
    if key:
        return provider, key, {"max_retries": 0}
    return os.environ["ANTHROPIC_BASE_URL"].rstrip("/"), os.environ["ANTHROPIC_AUTH_TOKEN"], {}


def read_claude(
    model: str, images: Images, key: str | None = None, bill: Bill | None = None
) -> tuple[dict, str]:
    """(the transcription, the model that served it), through the gateway or, with `key`, straight from Anthropic.

    On a key, `bill` gets what the provider says the call used before the answer is judged: an answer cut short is
    paid for too.
    """
    import anthropic
    from anthropic.types import ImageBlockParam, TextBlockParam

    address, secret, options = _account(key, "https://api.anthropic.com")
    token = None if key else secret
    client = anthropic.Anthropic(base_url=address, api_key=key, auth_token=token, **options)
    content: list[TextBlockParam | ImageBlockParam] = []
    for label, data in images:
        png = base64.b64encode(data).decode()
        content.append({"type": "text", "text": label})
        content.append(
            {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": png}}
        )
    content.append({"type": "text", "text": ASK})
    resp = client.messages.create(
        model=model,
        max_tokens=MAX_TOKENS,
        system=INSTRUCTIONS,
        output_config={"effort": "high", "format": {"type": "json_schema", "schema": SCHEMA}},
        messages=[{"role": "user", "content": content}],
    )
    if bill:
        bill(spend.counted(spend.anthropic_usage, resp.usage))
    if resp.stop_reason != "end_turn":
        raise RuntimeError(f"claude stop_reason={resp.stop_reason}")
    return json.loads(next(b.text for b in resp.content if b.type == "text")), resp.model


def read_openai(
    model: str, images: Images, key: str | None = None, bill: Bill | None = None
) -> tuple[dict, str]:
    """As read_claude, at OpenAI.

    On a key the output is limited to MAX_TOKENS, reasoning included, which bounds what the call can cost. Through the
    gateway it is not: whether a gateway passes a limit on is not known.
    """
    import openai
    from openai.types.responses import ResponseInputMessageContentListParam

    address, secret, options = _account(key, "https://api.openai.com")
    client = openai.OpenAI(base_url=address + "/v1", api_key=secret, **options)
    content: ResponseInputMessageContentListParam = []
    for label, data in images:
        url = "data:image/png;base64," + base64.b64encode(data).decode()
        content.append({"type": "input_text", "text": label})
        content.append({"type": "input_image", "detail": "high", "image_url": url})
    content.append({"type": "input_text", "text": ASK})
    resp = client.responses.create(
        model=model,
        instructions=INSTRUCTIONS,
        input=[{"role": "user", "content": content}],
        text={"format": {"type": "json_schema", "name": "report", "schema": SCHEMA, "strict": True}},
        max_output_tokens=MAX_TOKENS if key else openai.omit,
    )
    if bill:
        bill(spend.counted(spend.openai_usage, resp.usage))
    if resp.status != "completed":
        raise RuntimeError(f"openai status={resp.status}")
    return json.loads(resp.output_text), resp.model


def read_path(sha: str, role: str) -> Path:
    return store.in_data(f"reads/{sha[:12]}.{role}")


def whole(rec: dict) -> bool:
    return bool(rec.get("complete")) and complete(rec.get("read"))


def given_up(rec: dict) -> bool:
    return rec.get("runs", 1) >= RUNS


def ask_gateway(model: str, images: Images) -> tuple[dict, str]:
    """An incomplete answer is asked again at once and a failure after a pause; the last of either is given back."""
    call = read_claude if model.startswith("claude") else read_openai
    for attempt in range(1, GATEWAY_TRIES + 1):
        try:
            data, served = call(model, images)
        except Exception:
            time.sleep(10 * attempt)
            if attempt == GATEWAY_TRIES:
                raise
            continue
        if complete(data):
            break
    return data, served


Way = tuple[Callable[..., tuple[dict, str]], str, str, str]


def ways_on_keys(role: str) -> list[Way]:
    """(call, model, key, how the record says it was read) for each key given, the read's own model first."""
    ways: list[Way] = []
    own = ROLES[role]["model"]
    if not own.startswith("claude") and (key := os.environ.get(OPENAI_KEY)):
        ways.append((read_openai, own, key, "openai-api"))
    keys = filter(None, map(os.environ.get, KEYS))
    return ways + [(read_claude, FALLBACK[role], key, "anthropic-api") for key in keys]


def unfinished(have: dict) -> bool:
    """Has `extract` something to do for this read: cut its image again, or ask for what the reader left out?"""
    return old_cut(have) or not (whole(have) or given_up(have))


def old_cut(have: dict) -> bool:
    """Was this read made before the cutter last changed, and not compared with the new crops since?"""
    return bool(have) and have.get("crop_version", 1) != CROP_VERSION


def still_cut_so(sha: str, role: str, have: dict) -> dict:
    """A read on record, made of the crops this cutter gives: it says so, and the next run does not cut its source."""
    if old_cut(have):
        have["crop_version"] = CROP_VERSION
        store.save(read_path(sha, role), have)
    return have


def get_read(sha: str, role: str, crops: dict) -> dict:
    """The read on record, when it was made of these crops by the best way there is; else a new one, kept."""
    own, prep = ROLES[role]["model"], ROLES[role]["prep"]
    imgs = images_for(prep, crops)
    crop_sha = store.sha256(b"".join(data for _, data in imgs))
    basis: dict = dict(source=sha, role=role, prep=prep, prompt_version=PROMPT_VERSION, cut=crops["cut"])
    have: dict = store.load(read_path(sha, role), {})

    def on_record(**more) -> bool:
        return bool(have) and all(have.get(k) == v for k, v in (basis | more).items())

    left_for_a_person = on_record() and given_up(have) and not have.get("complete")
    if left_for_a_person or (on_record(model=own) and (whole(have) or given_up(have))):
        return still_cut_so(sha, role, have)

    def keep(data: dict, served: str, model: str, via: str | None = None) -> dict:
        rec = basis | dict(crop_version=CROP_VERSION, crop_sha256=crop_sha, model=model, served_by=served)
        rec |= dict(read=data, complete=complete(data)) | (dict(via=via) if via else {})
        if whole(have) and on_record() and not rec["complete"]:
            return still_cut_so(sha, role, have)  # a stand-in's whole read stands until a better one is whole
        if (on_record() and not rec["complete"]) if via else on_record(model=own):
            rec["runs"] = have.get("runs", 1) + 1
        store.save(read_path(sha, role), rec)
        return rec

    last: Exception | None = None
    gateway = os.environ.get(READS) != "keys"
    if gateway:
        try:
            data, served = ask_gateway(own, imgs)
        except Exception as e:
            last = e
        else:
            return keep(data, served, own)

    ways = ways_on_keys(role)
    if not gateway and not ways:
        raise RuntimeError(f"{sha[:12]} read {role}: {READS}=keys and no key is given")
    paid_for = [whole(have) and on_record(model=m, via=via) for _, m, _, via in ways]
    better = paid_for.index(True) if any(paid_for) else len(ways)
    if any(paid_for) and gateway:
        return still_cut_so(sha, role, have)  # no second paid call while the gateway stays down
    for call, model, key, via in ways[:better]:
        try:
            worst = spend.worst_case(model, input_bound(model, imgs), MAX_TOKENS)
            with spend.paid(model, worst, f"{sha[:12]}.{role}") as bill:
                data, served = call(model, imgs, key=key, bill=bill)
        except Exception as e:  # a refusal by the spend cap too: the next way is priced on its own
            if not isinstance(last, spend.CapReached):  # the runbook takes CapReached for the $20 stop
                last = e
            continue
        return keep(data, served, model, via)
    if any(paid_for):
        return still_cut_so(sha, role, have)  # the better ways failed again: the read already paid for stands
    raise RuntimeError(f"{sha[:12]} read {role}: {type(last).__name__}: {str(last)[:300]}")


def settled(sha: str) -> bool:
    """Do both reads stand, so that a run has nothing to ask? The crops are not cut to find out."""
    for role, own in ROLES.items():
        have = store.load(read_path(sha, role))
        if not have or unfinished(have) or (have["source"], have["prompt_version"]) != (sha, PROMPT_VERSION):
            return False
        left_for_a_person = given_up(have) and not have.get("complete")
        if have["model"] != own["model"] and not left_for_a_person:
            return False
    return True


def read_source(sha: str, src: dict) -> int:
    """Both reads of one source: how many failed. A source that cannot be cut or read is reported, the others go on."""
    try:
        crops = make_crops(store.image_path(sha, src).read_bytes())
    except Exception as e:  # not an image, or a layout nobody has measured: held for a person
        print(f"HELD {sha[:12]} {src['name']}: {type(e).__name__}: {e}", flush=True)
        return 1
    bad = 0
    for role in ROLES:
        t0, new = time.time(), not read_path(sha, role).exists()
        try:
            rec = get_read(sha, role, crops)
        except Exception as e:
            print(f"FAILED {e}", flush=True)
            bad += 1
            continue
        if not rec["complete"]:
            print(f"INCOMPLETE {sha[:12]} read {role}, attempt {rec.get('runs', 1)}", flush=True)
            bad += 1
        elif new:
            print(f"{sha[:12]} {role} ok {time.time() - t0:.0f}s", flush=True)
    return bad


def run(workers: int = 3, only: list[str] | None = None) -> int:
    man = store.manifest()
    todo = [sha for sha in sorted(man) if not only or sha.startswith(tuple(only))]
    jobs = [sha for sha in todo if not settled(sha)]
    with ThreadPoolExecutor(workers) as ex:
        failed = sum(ex.map(lambda sha: read_source(sha, man[sha]), jobs))
    print(f"sources {len(todo)}, needing work {len(jobs)}, failed {failed}")
    return 1 if failed else 0
