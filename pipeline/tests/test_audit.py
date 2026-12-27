"""The audit's intake (ADR 0005): only a full blind transcription of a known image, by a model that made neither of its
reads, reaches data/audits/."""

import json
import os

import pytest
from sbo import audit, reconciler, store
from world import CUT, WEEK, World, lost, read

FABLE = "claude-fable-5-2"
WHOLE = read(WEEK)


@pytest.fixture
def sid(box, monkeypatch) -> str:
    """One report, read by reader-a and reader-b and not audited."""
    monkeypatch.setattr(audit, "pack", lambda only=None: [])  # no image here to cut crops from
    w = World()
    one = w.source(WHOLE, audit=None)
    w.write(store.DATA)
    reconciler.run()
    return one


def reads_by(sid: str, a: str = "claude-opus-5-5", b: str = FABLE) -> None:
    """Who made the image's reads. Read B falls to the auditor's own model after a day the gateway was down."""
    for role, model in (("a", a), ("b", b)):
        name = f"reads/{sid}.{role}"
        store.put(name, store.data(name) | dict(model=model, served_by=model))


def wrote(sid: str, who: str, rd=WHOLE) -> None:
    store.write(audit.AUDIT / WEEK / sid / f"audit-read.{who}.json", json.dumps(rd).encode())
    store.write(audit.AUDIT / WEEK / sid / audit.CUT, CUT.encode())


def test_a_full_transcription_is_taken_once_with_its_model_and_date(sid):
    as_text = WHOLE | dict(entries=[e | dict(rank=str(e["rank"])) for e in WHOLE["entries"]])
    wrote(sid, "gemini", as_text)
    # the route the auditor ran on names an account: it is left out
    assert audit.take("2026-12-07", {"gemini": "my-provider/gemini-4-neon"}) == (1, [])
    taken = store.data(f"audits/{sid}.gemini")
    assert taken["read"] == WHOLE  # its ranks read as numbers
    assert (taken["auditor"], taken["model"], taken["taken"]) == ("gemini", "gemini-4-neon", "2026-12-07")
    # the same reading keeps its date and model, and needs no model named again
    assert audit.take("2026-12-09", {}) == (0, []) and store.data(f"audits/{sid}.gemini") == taken


RANKS_ONLY = dict(header={}, entries=[dict(rank=i) for i in range(1, 11)])


@pytest.mark.parametrize(
    "rd, model, why",
    [
        (lost(WHOLE, 10), "grok-4.7", "incomplete transcription"),
        (RANKS_ONLY, "grok-4.7", "incomplete transcription"),
        ("not a transcription", "grok-4.7", "incomplete transcription"),
        (WHOLE, "", "no model given for the auditor grok"),
        (WHOLE, "---", "no model given for the auditor grok"),
        (WHOLE, FABLE, f"{FABLE} made read b of this image"),
        (WHOLE, "Claude Opus 5.5", "Claude Opus 5.5 made read a of this image"),  # as a person writes it
        # an auditor's model can be named with its provider's route
        (WHOLE, f"my-provider/{FABLE}", "made read b of this image"),
    ],
)
def test_a_transcription_that_is_no_independent_reading_is_refused(sid, sbo, rd, model, why):
    reads_by(sid)
    wrote(sid, "grok", rd)
    wrote(sid, "gemini")
    code, out, _ = sbo("audit-take", "--model", f"grok={model}", "gemini=gemini-4-neon")
    assert code == 1 and why in out and "1 transcription(s) written to data/audits/, 1 refused" in out
    assert [p.name for p in (store.DATA / "audits").iterdir()] == [f"{sid}.gemini.json"]


def test_a_transcription_of_an_unknown_image_is_refused(sid):
    wrote("0" * 12, "grok")
    taken, refused = audit.take("2026-12-07", {"grok": "grok-4.7"})
    assert taken == 0 and "unknown source" in refused[0]


def test_an_image_the_auditors_model_read_is_left_out_of_its_list_and_named_on_the_screen(sid, sbo):
    """audit-take would refuse that transcription. stdout goes into the auditor's todo.txt, so the reason is on
    stderr; the plain list still names the image, so the next run goes on to ask the gateway for read B again."""
    folder = f"{audit.AUDIT / WEEK / sid}/"
    reads_by(sid)
    code, out, err = sbo("audit-todo", "--model", FABLE)
    why = f"{FABLE} made read b of this image; an auditor must have made neither"
    assert (code, out.split(), err) == (0, [], f"left out: {folder}: {why}\n")
    assert sbo("audit-todo") == (0, folder + "\n", "")
    # an audit that model made before read B fell to it no longer counts; a third pair of eyes does
    full = next(iter(store.manifest()))
    store.put(f"audits/{sid}.claude", dict(source=full, auditor="claude", model=FABLE, cut=CUT, read=WHOLE))
    assert sbo("audit-todo")[1] == folder + "\n"
    store.put(f"audits/{sid}.grok", dict(source=full, auditor="grok", model="grok-4.7", cut=CUT, read=WHOLE))
    assert sbo("audit-todo")[1].split() == []
    reads_by(sid, b="gpt-6.2-astra")
    assert sbo("audit-todo", "--auditor", "claude", "--model", FABLE)[1:] == ("\n", "")


def test_a_batch_never_counts_an_old_file_under_a_new_model(sid):
    wrote(sid, "claude")
    audit.todo(model=FABLE)
    assert audit.take("2026-12-01", {"claude": FABLE}) == (0, [])
    after = store.load(audit.AUDIT / "batch.json")["since"] + 1
    os.utime(audit.AUDIT / WEEK / sid / "audit-read.claude.json", ns=(after, after))
    assert audit.take("2026-12-01", {"claude": FABLE}) == (1, [])


def test_an_audit_with_no_model_and_a_second_read_by_the_first_ones_model_are_no_evidence(sid):
    full = next(iter(store.manifest()))
    store.put(f"audits/{sid}.claude", dict(source=full, auditor="claude", read=WHOLE))
    assert reconciler.audits_on_disk({})[0] == {}
    reads_by(sid, b="Claude Opus 5.5")
    reads = reconciler.reads_on_disk()
    assert (reads[full, "a"]["complete"], reads[full, "b"]["complete"]) == (True, False)


def test_an_audit_of_other_crops_than_the_readers_saw_does_not_count_and_is_asked_again(sid):
    """The cutter learned a new design and the reads were made again, but not the audit of the cards cut through."""
    full = next(iter(store.manifest()))
    made = dict(source=full, auditor="claude", model=FABLE, read=WHOLE)
    for cut in ({}, dict(cut="another design")):
        store.put(f"audits/{sid}.claude", made | cut)
        counted, why = reconciler.audits_on_disk(reconciler.reads_on_disk())
        assert counted == {} and "other crops" in why[0]
        assert audit.todo()[0] == [f"{audit.AUDIT / WEEK / sid}/"]
    store.put(f"audits/{sid}.claude", made | dict(cut=CUT))
    assert audit.todo()[0] == []


def test_a_transcription_beside_crops_nobody_knows_the_cut_of_is_refused(sid):
    wrote(sid, "claude")
    (audit.AUDIT / WEEK / sid / audit.CUT).unlink()
    taken, (why,) = audit.take("2026-12-07", {"claude": FABLE})
    assert taken == 0 and "how its crops were cut" in why


def test_a_new_cut_replaces_the_crops_with_what_was_transcribed_from_them(box, monkeypatch):
    w = World()
    sid = w.source(WHOLE, audit=None)
    w.write(store.DATA)
    reconciler.run()
    store.write(store.IMAGES / f"{w.sha(sid)}.png", b"")

    def pack(cut: str, card: bytes) -> bool:
        """Pack crops cut so, with these bytes: is the transcription still there?"""
        monkeypatch.setattr(audit, "make_crops", lambda _: dict(header=b"h", cards=[card] * 10, cut=cut))
        audit.pack()
        return (audit.AUDIT / WEEK / sid / "audit-read.claude.json").exists()

    pack(CUT, b"card")
    wrote(sid, "claude")
    assert pack(CUT, b"the same card, written by another Pillow") and not pack("another design", b"card")
